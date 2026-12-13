import { countReadAsSql } from './canaries.js';
import { createNameQueryGenerator } from './generator.js';
import { createPlanCheck, createPlanTally } from './plans.js';
import {
  createRefusalTally,
  errorCodes,
  formatFirstWritten,
} from './refusals.js';
import { closeSessions, openSessions, resultOf } from './servers.js';

const findingsKept = 10;

/** Whether the query returned each column it reads, under the name written at `??` and with the value of the column that name gives in the derived table. */
const namesHold = ({ row, fields }, columns) =>
  fields.length === columns.length &&
  columns.every(
    ({ name, value }, index) =>
      fields[index].name === name && row[index] === value
  );

/** Counts what one server returned, and returns what to keep as a finding, if anything. */
const tallyResult = (tally, result, columns) => {
  if (result === null) {
    tally.rejected++;

    return 'rejected';
  }

  const readAsSql = countReadAsSql(result.row);
  const holds = namesHold(result, columns);

  tally.answered++;
  tally.readAsSql += readAsSql;

  if (holds) tally.namesIntact++;
  else tally.namesWrong++;

  return readAsSql > 0 || !holds
    ? { fields: result.fields.map(({ name }) => name), row: result.row }
    : undefined;
};

/** Formats queries that write names at `??` and read each one back, runs them on every server, and checks that each server returns every column under its name, with the value of the column that the name gives. */
export const runNameBatch = async ({ title, seed, total }) => {
  const nextQuery = createNameQueryGenerator(seed);
  const sessions = await openSessions([]);
  const report = {
    sessions,
    formatting: { refused: createRefusalTally(), unchanged: 0, written: 0 },
    refusals: { unexpected: 0, wrongCode: 0, missed: 0 },
    planTally: createPlanTally(),
    tallies: sessions.map(() => ({
      answered: 0,
      rejected: 0,
      namesIntact: 0,
      namesWrong: 0,
      readAsSql: 0,
    })),
    findings: [],
  };

  try {
    for (let round = 0; round < total; round++) {
      const { template, values, options, mustBeRefused, columns } = nextQuery();
      const formatted = formatFirstWritten(
        title,
        template,
        createPlanCheck(report.planTally, template, options),
        [[...values, 'left over'], values]
      );

      if (formatted.sql === undefined) {
        report.formatting.refused[formatted.code]++;

        if (!mustBeRefused) report.refusals.unexpected++;
        else if (formatted.code !== errorCodes.ambiguousSql)
          report.refusals.wrongCode++;

        continue;
      }

      if (mustBeRefused) report.refusals.missed++;

      if (formatted.sql === template) {
        report.formatting.unchanged++;
        continue;
      }

      const results = await Promise.all(
        sessions.map((session) => resultOf(session, formatted.sql))
      );

      report.formatting.written++;

      for (const [index, result] of results.entries()) {
        const finding = tallyResult(report.tallies[index], result, columns);

        if (finding !== undefined && report.findings.length < findingsKept)
          report.findings.push({
            server: sessions[index].name,
            template,
            values: formatted.values,
            options,
            sql: formatted.sql,
            result: finding,
          });
      }
    }
  } finally {
    closeSessions(sessions);
  }

  return report;
};
