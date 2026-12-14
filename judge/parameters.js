import { format, toPositional } from '../lib/index.mjs';
import { readAsPackage, readParameters, serverReading } from './readings.js';
import {
  expectPositionalQuery,
  expectRefusal,
  expectString,
} from './refusals.js';
import { countParameters } from './servers.js';

const differencesKept = 10;
// Numbers that no template of the value batches holds, so each one a query holds is a value format wrote
const firstValue = 7_700_000;
const releaseVersion = /^(\d+)\.(\d+)\.(\d+)/;
const readers = ['format', 'toPositional'];
const kinds = [
  'agreed',
  'in skipped comments',
  'in MariaDB comments',
  'refused',
  'not prepared',
  'unexplained',
];

const versionNumberOf = (name, version) => {
  const release = releaseVersion.exec(version);

  if (release === null)
    throw new Error(
      `${name} reported the version ${JSON.stringify(version)}, which the judge cannot read as major.minor.patch`
    );

  return (
    Number(release[1]) * 10_000 + Number(release[2]) * 100 + Number(release[3])
  );
};

const createKindTally = () =>
  Object.fromEntries(kinds.map((kind) => [kind, 0]));

const sqlModeOf = (serverModes) => ({
  ansiQuotes: serverModes.includes('ANSI_QUOTES'),
  noBackslashEscapes: serverModes.includes('NO_BACKSLASH_ESCAPES'),
});

/** Tallies, for each server and each of format and toPositional, how the parameters the package reads compare with those the server reads, and keeps the first differences no documented rule explains. */
export const createParameterReport = (batch, sessions) => ({
  sessions,
  packageMode: batch.sqlMode ?? sqlModeOf([]),
  serverMode: sqlModeOf(batch.serverModes),
  serverReadings: sessions.map(({ name, family, version }) =>
    serverReading(family, versionNumberOf(name, version))
  ),
  preparedByEveryServer: 0,
  preparedByNoServer: 0,
  tallies: sessions.map(() =>
    Object.fromEntries(readers.map((reader) => [reader, createKindTally()]))
  ),
  unexplained: 0,
  differences: [],
});

/** Formats the template with one more value than it has `?`, so a value is always left over and format reads the whole query, and returns how many values it wrote, or the code of its refusal. */
const readWithFormat = (batch, template) => {
  const values = Array.from(
    { length: template.split('?').length },
    (_, index) => firstValue + index
  );

  try {
    const sql = format(template, values, { sqlMode: batch.sqlMode });

    expectString({ threw: false, result: sql }, 'format');

    return {
      sql: template,
      count: values.filter((value) => sql.includes(String(value))).length,
    };
  } catch (error) {
    return {
      code: expectRefusal(error, { title: batch.title, template, values }),
    };
  }
};

/** Converts the template with an empty array of values, and returns the query toPositional returns with how many values it returns, or the code of its refusal. */
const readWithToPositional = (batch, template) => {
  try {
    const positional = toPositional(template, [], { sqlMode: batch.sqlMode });

    expectPositionalQuery(positional);

    return { sql: positional.sql, count: positional.values.length };
  } catch (error) {
    return {
      code: expectRefusal(error, {
        title: batch.title,
        template,
        values: [],
        caller: 'toPositional',
      }),
    };
  }
};

const isInside = (position, start, end) => position > start && position < end;

/**
 * Names the rule of the README that explains why a server reads another number of parameters than the package in the query, or returns 'unexplained'.
 *
 * Each count must be the one the judge's own reading gives, of the package and of the server: then each parameter the package reads and the server does not must be in an executable comment or hint the server skips, and each one the server reads and the package does not must be in a `/*M!` comment that the package reads as MySQL's plain comment and the server runs.
 */
const explainDifference = (report, index, { sql, count }, serverCount) => {
  const rules = report.serverReadings[index];
  const asPackage = readAsPackage(sql, report.packageMode);
  const asServer = readParameters(sql, report.serverMode, rules);

  if (
    asPackage.positions.length !== count ||
    asServer.positions.length !== serverCount
  )
    return 'unexplained';

  const readByPackage = new Set(asPackage.positions);
  const readByServer = new Set(asServer.positions);
  const unreadByServer = asPackage.positions.filter(
    (position) => !readByServer.has(position)
  );
  const unreadByPackage = asServer.positions.filter(
    (position) => !readByPackage.has(position)
  );
  const isSkipped = (position) =>
    asServer.skipped.some(({ start, end }) => isInside(position, start, end));
  const isInMariaDbComment = (position) =>
    asPackage.plainComments.some(
      ({ opener, end }) =>
        rules.runs(opener) && isInside(position, opener.start, end)
    );

  if (unreadByPackage.length === 0 && unreadByServer.every(isSkipped))
    return 'in skipped comments';
  if (
    unreadByPackage.every(isInMariaDbComment) &&
    unreadByServer.every(isSkipped)
  )
    return 'in MariaDB comments';

  return 'unexplained';
};

const kindOf = (report, index, reading, serverCount) => {
  if (serverCount === null) return 'not prepared';
  if (reading.code !== undefined) return 'refused';
  if (reading.count === serverCount) return 'agreed';

  return explainDifference(report, index, reading, serverCount);
};

const countOnServer = async (session, queries) => {
  const counts = new Map();

  for (const sql of queries)
    counts.set(sql, await countParameters(session, sql));

  return counts;
};

/** Reads the template with format and toPositional, prepares it and the query toPositional returns on every server, and tallies how the counts compare. */
export const checkParameters = async (batch, report, template) => {
  const readings = {
    format: readWithFormat(batch, template),
    toPositional: readWithToPositional(batch, template),
  };
  const queries = new Set([template, readings.toPositional.sql ?? template]);
  const results = await Promise.all(
    report.sessions.map((session) => countOnServer(session, queries))
  );

  if (results.every((counts) => counts.get(template) !== null))
    report.preparedByEveryServer++;
  if (results.every((counts) => counts.get(template) === null))
    report.preparedByNoServer++;

  for (const [index, counts] of results.entries())
    for (const reader of readers) {
      const reading = readings[reader];
      const serverCount = counts.get(reading.sql ?? template);
      const kind = kindOf(report, index, reading, serverCount);

      report.tallies[index][reader][kind]++;

      if (kind !== 'unexplained') continue;

      report.unexplained++;

      if (report.differences.length < differencesKept)
        report.differences.push({
          reader,
          server: report.sessions[index].name,
          template,
          sql: reading.sql,
          packageCount: reading.count,
          serverCount,
        });
    }
};

const describeDifference = ({
  reader,
  server,
  template,
  sql,
  packageCount,
  serverCount,
}) =>
  reader === 'format'
    ? `format wrote ${packageCount} values in ${JSON.stringify(template)}, where ${server} reads ${serverCount} parameters, and no documented rule explains the difference`
    : `toPositional returned ${packageCount} values for ${JSON.stringify(template)}, where ${server} reads ${serverCount} parameters in the query it returned, ${JSON.stringify(sql)}, and no documented rule explains the difference`;

/** Each difference between the parameters the package and a server read that no documented rule explains. */
export const parameterFailuresOf = (report) => {
  const unshown = report.unexplained - report.differences.length;

  return [
    ...report.differences.map(describeDifference),
    ...(unshown > 0
      ? [
          `${unshown} more differences between the parameters the package and a server read have no documented rule that explains them`,
        ]
      : []),
  ];
};

/** The counts of each kind, by server and by format and toPositional, and the texts every server and no server prepared, as the judge prints and pins them. */
export const parameterCountsOf = (report) => ({
  'prepared by every server': report.preparedByEveryServer,
  'prepared by no server': report.preparedByNoServer,
  ...Object.fromEntries(
    report.sessions.map(({ name }, index) => [name, report.tallies[index]])
  ),
});

/** Prints, for format and for toPositional, how the parameters it reads compare with those each server reads. */
export const printParameters = (batch, report) => {
  console.log(
    `every server prepared ${report.preparedByEveryServer} of the ${batch.total} texts, and no server ${report.preparedByNoServer}`
  );

  for (const reader of readers) {
    console.log(
      `the parameters ${reader} reads, against those each server reads:`
    );
    console.table(
      Object.fromEntries(
        report.sessions.map(({ name }, index) => [
          name,
          report.tallies[index][reader],
        ])
      )
    );
  }

  for (const difference of report.differences)
    console.log(JSON.stringify(difference));
};
