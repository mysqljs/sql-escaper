import { format } from '../lib/index.mjs';
import { canaries, readRow } from './canaries.js';
import { createTextGenerator } from './generator.js';
import { closeSessions, firstRowOf, openSessions } from './servers.js';

// format runs stricter checks when values are left over.
const valueCounts = [40, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const findingsKept = 10;

const tryFormat = (template, values, sqlMode) => {
  try {
    return format(template, values, {
      unsafe: { expandObjects: true },
      sqlMode,
    });
  } catch (error) {
    if (error instanceof TypeError) return null;

    throw error;
  }
};

const formatWithCanaries = (template, kind, sqlMode) => {
  for (const count of valueCounts) {
    const values = Array.from({ length: count }, (_, index) =>
      canaries[kind](index + 1)
    );
    const sql = tryFormat(template, values, sqlMode);

    if (sql !== null) return sql;
  }

  return null;
};

const tallyRows = (report, query, rows) => {
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const tally = report.tallies[index];

    if (row === null) {
      tally.rejected++;
      continue;
    }

    const values = readRow(row, query.kind);

    tally.answered++;
    tally.intact += values.intact;
    tally.joined += values.joined;
    tally.readAsSql += values.readAsSql;

    if (values.readAsSql > 0 && report.findings.length < findingsKept)
      report.findings.push({
        server: report.sessions[index].name,
        ...query,
        row,
      });
  }
};

export const runBatch = async ({
  seed,
  total,
  sqlMode,
  serversWithoutBackslashEscapes,
  canaryKinds,
  extraOpeners,
}) => {
  const nextText = createTextGenerator(
    seed,
    sqlMode !== undefined,
    extraOpeners
  );
  const sessions = await openSessions(serversWithoutBackslashEscapes);
  const report = {
    sessions,
    formatting: { rejected: 0, unchanged: 0, written: 0 },
    tallies: sessions.map(() => ({
      answered: 0,
      rejected: 0,
      intact: 0,
      joined: 0,
      readAsSql: 0,
    })),
    findings: [],
  };

  try {
    for (let round = 0; round < total; round++) {
      const template = nextText();

      for (const kind of canaryKinds) {
        const sql = formatWithCanaries(template, kind, sqlMode);

        if (sql === null) {
          report.formatting.rejected++;
          continue;
        }

        if (sql === template) {
          report.formatting.unchanged++;
          continue;
        }

        const rows = await Promise.all(
          sessions.map((session) => firstRowOf(session, sql))
        );

        report.formatting.written++;
        tallyRows(report, { kind, template, sql }, rows);
      }
    }
  } finally {
    closeSessions(sessions);
  }

  return report;
};
