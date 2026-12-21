import { format, toPositional } from '../lib/index.mjs';
import { explain, explainedKinds, readTemplate } from './explanations.js';
import { serverReading } from './readings.js';
import {
  expectPositionalQuery,
  expectRefusal,
  expectString,
} from './refusals.js';
import { countParameters } from './servers.js';

const differencesKept = 10;
// Numbers that no template of the value batches holds, so each one a query holds is a value format wrote
const firstValue = 7_700_000;
// A name that toPositional converts where it converts a `?`, with the name characters right after it
const placeholderName = ':p';
const nameCharacter = /[0-9A-Z_a-z]/;
const releaseVersion = /^(\d+)\.(\d+)\.(\d+)/;
const readers = ['format', 'toPositional'];
const uncompared = ['refused', 'not prepared'];
const reasons = {
  server: 'the judge cannot read the parameters of that server',
  package: 'it reads otherwise than the README says',
  refusal: 'the README says it refuses the text',
  rule: 'no documented rule explains the difference',
};
const kinds = ['agreed', ...explainedKinds, ...uncompared, 'unexplained'];
const comparedKinds = kinds.filter((kind) => !uncompared.includes(kind));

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
  context: {
    packageMode: batch.sqlMode ?? sqlModeOf([]),
    serverMode: sqlModeOf(batch.serverModes),
    readings: sessions.map(({ name, family, version }) =>
      serverReading(family, versionNumberOf(name, version))
    ),
  },
  preparedByEveryServer: 0,
  preparedByNoServer: 0,
  tallies: sessions.map(() =>
    Object.fromEntries(readers.map((reader) => [reader, createKindTally()]))
  ),
  unexplained: 0,
  differences: [],
});

/** The positions of the `?` where `written` holds a value of `values` instead, in order, or null when it differs from the template anywhere else. */
const writtenPositions = (template, written, values) => {
  const positions = [];
  let cursor = 0;

  for (let position = 0; position < template.length; position++) {
    const value = String(values[positions.length]);

    if (template[position] === '?' && written.startsWith(value, cursor)) {
      positions.push(position);
      cursor += value.length;
    } else if (written[cursor] === template[position]) cursor++;
    else return null;
  }

  return cursor === written.length ? positions : null;
};

/** Formats the template with one more value than it has `?`, so a value is always left over and format reads the whole query, and returns the positions of the `?` it wrote a value at, the code of its refusal, or the query it wrote when that query differs from the template elsewhere. */
const readWithFormat = (batch, template) => {
  const values = Array.from(
    { length: template.split('?').length },
    (_, index) => firstValue + index
  );
  let sql;

  try {
    sql = format(template, values, { sqlMode: batch.sqlMode });

    expectString({ threw: false, result: sql }, 'format');
  } catch (error) {
    return {
      code: expectRefusal(error, { title: batch.title, template, values }),
    };
  }

  const positions = writtenPositions(template, sql, values);

  return positions === null
    ? { mismatch: `format wrote ${JSON.stringify(sql)}` }
    : { positions };
};

const convert = (batch, template, values) => {
  try {
    const positional = toPositional(template, values, {
      sqlMode: batch.sqlMode,
    });

    expectPositionalQuery(positional);

    return positional;
  } catch (error) {
    return {
      code: expectRefusal(error, {
        title: batch.title,
        template,
        values,
        caller: 'toPositional',
      }),
    };
  }
};

/** The positions of the `?` that toPositional converts in the template, read from the query it returns for the template with each `?` written as a name, or null when that query or its values are not the conversion of the same placeholders. */
const convertedPositions = (template, named, count) => {
  if (named.code !== undefined || named.values.length !== count) return null;

  const positions = [];
  let cursor = 0;

  for (let position = 0; position < template.length; position++) {
    if (template[position] === '?' && named.sql[cursor] === '?') {
      positions.push(position);
      cursor++;

      while (nameCharacter.test(template[position + 1] ?? '')) position++;
    } else if (
      template[position] === '?' &&
      named.sql.startsWith(placeholderName, cursor)
    )
      cursor += placeholderName.length;
    else if (named.sql[cursor] === template[position]) cursor++;
    else return null;
  }

  return positions.length === count ? positions : null;
};

/** Converts the template with an empty array of values, which holds no `:name`, so toPositional must return it as it is, and returns the positions of the `?` it converts, the code of its refusal, or how its result differs from such a conversion. */
const readWithToPositional = (batch, template) => {
  const positional = convert(batch, template, []);

  if (positional.code !== undefined) return positional;
  if (positional.sql !== template)
    return {
      mismatch: `toPositional returned ${JSON.stringify(positional.sql)}, which is not the template`,
    };

  const positions = convertedPositions(
    template,
    convert(batch, template.replaceAll('?', placeholderName), {}),
    positional.values.length
  );

  return positions === null
    ? {
        mismatch: `toPositional returned ${positional.values.length} values, but refuses or converts other placeholders when each \`?\` is the name ${placeholderName}`,
      }
    : { positions };
};

const kindOf = (read, place, reading, serverCount) => {
  if (serverCount === null) return { kind: 'not prepared' };
  if (reading.code !== undefined) return { kind: 'refused' };
  if (reading.mismatch !== undefined)
    return { kind: 'unexplained', reason: reading.mismatch };

  return explain(read, place, reading.positions, serverCount);
};

const describeDifference = ({
  reader,
  server,
  template,
  reason,
  read,
  count,
}) =>
  `${reader} reads parameters at ${JSON.stringify(read.package)} in ${JSON.stringify(template)}, where ${server} reads ${count}, at ${JSON.stringify(read.server)} by the judge's reading, and ${reasons[reason] ?? reason}`;

/** Reads the template with format and toPositional, prepares it on every server, and tallies how the parameters each server reads compare with those each reader reads. */
export const checkParameters = async (batch, report, template) => {
  const readings = {
    format: readWithFormat(batch, template),
    toPositional: readWithToPositional(batch, template),
  };
  const counts = await Promise.all(
    report.sessions.map((session) => countParameters(session, template))
  );
  const read = readTemplate(template, report.context);

  if (counts.every((count) => count !== null)) report.preparedByEveryServer++;
  if (counts.every((count) => count === null)) report.preparedByNoServer++;

  for (const [server, count] of counts.entries())
    for (const reader of readers) {
      const reading = readings[reader];
      const { kind, reason } = kindOf(read, { reader, server }, reading, count);

      report.tallies[server][reader][kind]++;

      if (kind !== 'unexplained') continue;

      report.unexplained++;

      if (report.differences.length < differencesKept)
        report.differences.push({
          reader,
          server: report.sessions[server].name,
          template,
          reason,
          read: {
            package: reading.positions ?? null,
            server: read.servers[server].positions,
          },
          count,
        });
    }
};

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

/** How many texts each server prepared that each reader did not refuse, so that their parameters were compared. */
export const comparedOf = (report) =>
  report.sessions.map(({ name }, server) => ({
    name,
    compared: Object.fromEntries(
      readers.map((reader) => {
        const tally = report.tallies[server][reader];

        return [
          reader,
          comparedKinds.reduce((sum, kind) => sum + tally[kind], 0),
        ];
      })
    ),
  }));

/** The counts of each kind, by server and by format and toPositional, and the texts every server and no server prepared, as the judge prints and pins them. */
export const parameterCountsOf = (report) => ({
  'prepared by every server': report.preparedByEveryServer,
  'prepared by no server': report.preparedByNoServer,
  ...Object.fromEntries(
    report.sessions.map(({ name }, server) => [name, report.tallies[server]])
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
        report.sessions.map(({ name }, server) => [
          name,
          report.tallies[server][reader],
        ])
      )
    );
  }

  for (const difference of report.differences)
    console.log(JSON.stringify(difference));
};
