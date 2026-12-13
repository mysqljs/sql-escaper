import { canaries, countIntactNames, readRow } from './canaries.js';
import { createPlanCheck, createPlanTally } from './plans.js';
import { createRefusalTally, formatFirstWritten } from './refusals.js';
import { closeSessions, openSessions, resultOf } from './servers.js';

// format runs stricter checks when values are left over.
const valueCounts = [40, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const findingsKept = 10;
const canaryValues = Object.fromEntries(
  Object.entries(canaries).map(([kind, canaryOf]) => [
    kind,
    valueCounts.map((count) =>
      Array.from({ length: count }, (_, index) => canaryOf(index + 1))
    ),
  ])
);

// Each template is compiled once and the plan used with every count of values, as an application reuses one
const formatWithCanaries = (batch, planTally, template, kind) =>
  formatFirstWritten(
    batch.title,
    template,
    createPlanCheck(planTally, template, { sqlMode: batch.sqlMode }),
    canaryValues[kind]
  );

const tallyResults = (batch, report, query, results) => {
  for (let index = 0; index < results.length; index++) {
    const result = results[index];
    const tally = report.tallies[index];

    if (result === null) {
      tally.rejected++;
      continue;
    }

    const values = readRow(result.row, query.kind);

    tally.answered++;
    tally.intact += values.intact;
    tally.joined += values.joined;
    tally.readAsSql += values.readAsSql;

    if (batch.readsNames)
      tally.namesIntact += countIntactNames(result.fields, query.kind);

    if (values.readAsSql > 0 && report.findings.length < findingsKept)
      report.findings.push({
        server: report.sessions[index].name,
        ...query,
        row: result.row,
      });
  }
};

export const runBatch = async (batch) => {
  const nextText = batch.createTexts(batch.seed);
  const sessions = await openSessions(batch.serverModes);
  const report = {
    sessions,
    formatting: { refused: createRefusalTally(), unchanged: 0, written: 0 },
    planTally: createPlanTally(),
    tallies: sessions.map(() => ({
      answered: 0,
      rejected: 0,
      intact: 0,
      namesIntact: 0,
      joined: 0,
      readAsSql: 0,
    })),
    findings: [],
  };

  try {
    for (let round = 0; round < batch.total; round++) {
      const template = nextText();

      for (const kind of batch.canaryKinds) {
        const { sql, code } = formatWithCanaries(
          batch,
          report.planTally,
          template,
          kind
        );

        if (sql === undefined) {
          report.formatting.refused[code]++;
          continue;
        }

        if (sql === template) {
          report.formatting.unchanged++;
          continue;
        }

        const results = await Promise.all(
          sessions.map((session) => resultOf(session, sql))
        );

        report.formatting.written++;
        tallyResults(batch, report, { kind, template, sql }, results);
      }
    }
  } finally {
    closeSessions(sessions);
  }

  return report;
};
