import { escape } from '../lib/index.mjs';
import { createRoutineGenerator } from './generator.js';
import { createPlanCheck, createPlanTally } from './plans.js';
import { createRefusalTally, formatFirstWritten } from './refusals.js';
import {
  closeSessions,
  openSessions,
  runFormattedQuery,
  runJudgeQuery,
  servers,
} from './servers.js';

const database = 'judge_routines';
const statementsPerDatabase = 1000;
const findingsKept = 10;
const routineName = 'routine()';

// Written at each placeholder of the probe: the body the server stores holds the token of each placeholder inside it
const tokenOf = (slot) => `'Token${slot}'`;

/** The text written at each placeholder of the template, or the placeholder itself where no value went, or null when the query does not line up with the template. */
const writtenTexts = (template, sql, used) => {
  const texts = [];
  let at = 0;
  let filled = 0;

  for (const character of template) {
    if (character !== '?') {
      if (!sql.startsWith(character, at)) return null;

      at += character.length;
      continue;
    }

    // A placeholder format leaves as it is, inside a string or a comment, takes no value
    const isLeft = sql[at] === '?' || filled === used.length;
    const text = isLeft ? '?' : escape(used[filled]);

    if (!isLeft) filled++;
    if (!sql.startsWith(text, at)) return null;

    texts.push(text);
    at += text.length;
  }

  return at === sql.length ? texts : null;
};

const resetDatabase = async (session) => {
  await runJudgeQuery(session, `DROP DATABASE IF EXISTS ${database}`);
  await runJudgeQuery(session, `CREATE DATABASE ${database}`);
  await runJudgeQuery(session, `USE ${database}`);
};

/** Creates the routine under a name of its own and returns its stored body, or null when the server rejects it. */
const createRoutine = async (session, sql, name) => {
  const created = await runFormattedQuery(
    session,
    sql.replace(routineName, `${name}()`)
  );

  if (created === null) return null;

  const [[[body]]] = await runJudgeQuery(session, {
    sql: 'SELECT ROUTINE_DEFINITION FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? AND ROUTINE_NAME = ?',
    values: [database, name],
    rowsAsArray: true,
  });

  return body;
};

const checkRoutine = async (session, tally, check, name) => {
  const probeBody = await createRoutine(session, check.probe, `probe_${name}`);
  const body = await createRoutine(session, check.sql, `routine_${name}`);

  if (body === null) {
    tally.rejected++;

    return null;
  }

  tally.created++;

  if (probeBody === null) return 'created only with the values';
  if (check.texts === null) {
    tally.unaligned++;

    return null;
  }

  const expected = check.texts.reduce(
    (text, written, slot) => text.split(tokenOf(slot)).join(written),
    probeBody
  );

  if (body !== expected) return 'stored another body';

  tally.intact++;

  return null;
};

/** Formats routine bodies of dollar-quoted text with values that hold their tag, creates each routine on the servers that read such text, and checks that every stored body holds what the probe of the template says, with each value written where its placeholder was. */
const runRoutineBatch = async ({ title, seed, total }) => {
  const nextRoutine = createRoutineGenerator(seed);
  const sessions = await openSessions(
    [],
    servers.filter((server) => server.readsDollarQuotedText)
  );
  const report = {
    sessions,
    formatting: { refused: createRefusalTally(), unchanged: 0, written: 0 },
    planTally: createPlanTally(),
    tallies: sessions.map(() => ({
      created: 0,
      rejected: 0,
      intact: 0,
      unaligned: 0,
      readDifferently: 0,
    })),
    findings: [],
  };

  try {
    for (let round = 0; round < total; round++) {
      const { template, values } = nextRoutine();
      const formatted = formatFirstWritten(
        title,
        template,
        createPlanCheck(report.planTally, template, undefined),
        values.map((_, index) => values.slice(0, values.length - index))
      );

      if (formatted.sql === undefined) {
        report.formatting.refused[formatted.code]++;
        continue;
      }

      if (formatted.sql === template) {
        report.formatting.unchanged++;
        continue;
      }

      if (report.formatting.written % statementsPerDatabase === 0)
        await Promise.all(sessions.map(resetDatabase));

      report.formatting.written++;

      const check = {
        probe: template
          .split('?')
          .reduce((probe, part, index) => probe + tokenOf(index - 1) + part),
        sql: formatted.sql,
        texts: writtenTexts(template, formatted.sql, formatted.values),
      };
      const verdicts = await Promise.all(
        sessions.map((session, index) =>
          checkRoutine(session, report.tallies[index], check, round)
        )
      );

      for (const [index, verdict] of verdicts.entries()) {
        if (verdict === null) continue;

        report.tallies[index].readDifferently++;

        if (report.findings.length < findingsKept)
          report.findings.push({
            server: sessions[index].name,
            verdict,
            template,
            values: formatted.values,
            sql: formatted.sql,
          });
      }
    }

    await Promise.all(
      sessions.map((session) =>
        runJudgeQuery(session, `DROP DATABASE IF EXISTS ${database}`)
      )
    );
  } finally {
    closeSessions(sessions);
  }

  return report;
};

/** Runs a batch of routines, and reads its tallies for the counts and failures the judge reports. */
export const routineBatch = {
  run: runRoutineBatch,
  columnsOf: (tally) => ({
    created: tally.created,
    rejected: tally.rejected,
    intact: tally.intact,
    'not lined up': tally.unaligned,
    'read differently': tally.readDifferently,
  }),
  failureOf: (name, { intact, readDifferently }, isSampled) => {
    if (readDifferently > 0)
      return `${name} stored ${readDifferently} routines whose values changed how it read the body`;
    if (isSampled && intact === 0)
      return `no routine came back intact from ${name}, so the batch checked nothing there`;

    return null;
  },
  formatsPerText: () => 1,
  answeredOf: (tally) => tally.created,
  intactOf: (tally) => tally.intact,
  intactItems: 'routines',
  formatFailuresOf: () => [],
};
