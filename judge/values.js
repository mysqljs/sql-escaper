import { canaries, readRow } from './canaries.js';
import { checkParameters, createParameterReport } from './parameters.js';
import { createPlanCheck, createPlanTally } from './plans.js';
import { createRefusalTally, formatFirstWritten } from './refusals.js';
import { closeSessions, openSessions, resultOf } from './servers.js';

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

const tallyResults = (report, query, results) => {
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

    if (values.readAsSql > 0 && report.findings.length < findingsKept)
      report.findings.push({
        server: report.sessions[index].name,
        ...query,
        row: result.row,
      });
  }
};

const runCanaries = async (batch, report, template) => {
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
      report.sessions.map((session) => resultOf(session, sql))
    );

    report.formatting.written++;
    tallyResults(report, { kind, template, sql }, results);
  }
};

const runValueBatch = async (batch) => {
  const nextText = batch.createTexts(batch.seed);
  const sessions = await openSessions(batch.serverModes);
  const preparing = [];

  try {
    preparing.push(...(await openSessions(batch.serverModes)));

    const report = {
      sessions,
      formatting: { refused: createRefusalTally(), unchanged: 0, written: 0 },
      planTally: createPlanTally(),
      tallies: sessions.map(() => ({
        answered: 0,
        rejected: 0,
        intact: 0,
        joined: 0,
        readAsSql: 0,
      })),
      findings: [],
      parameters: createParameterReport(batch, preparing),
    };

    for (let round = 0; round < batch.total; round++) {
      const template = nextText();

      // Each server prepares the template on a connection of its own while it runs the canaries
      await Promise.all([
        runCanaries(batch, report, template),
        checkParameters(batch, report.parameters, template),
      ]);
    }

    return report;
  } finally {
    closeSessions(sessions);
    closeSessions(preparing);
  }
};

/** Runs a batch of values, and reads its tallies for the counts and failures the judge reports. */
export const valueBatch = {
  run: runValueBatch,
  columnsOf: (tally) => ({
    answered: tally.answered,
    rejected: tally.rejected,
    intact: tally.intact,
    joined: tally.joined,
    'read as SQL': tally.readAsSql,
  }),
  failureOf: (name, { intact, readAsSql }, isSampled) => {
    if (readAsSql > 0) return `${name} read ${readAsSql} values as SQL`;
    if (isSampled && intact === 0)
      return `no value came back from ${name}, so the batch checked nothing there`;

    return null;
  },
  formatsPerText: (batch) => batch.canaryKinds.length,
  answeredOf: (tally) => tally.answered,
  intactOf: (tally) => tally.intact,
  intactItems: 'values',
  formatFailuresOf: () => [],
};
