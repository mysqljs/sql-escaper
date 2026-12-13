import { constants } from 'node:os';
import process from 'node:process';
import { runBatch } from './batch.js';
import { printContainers, removeServers, startServers } from './compose.js';
import {
  countsName,
  countsOf,
  findChangedCounts,
  findInvalidCounts,
  pinCommand,
  readPinned,
  serverCountsOf,
  writeCounts,
} from './counts.js';
import {
  createAnsiQuotesTextGenerator,
  createTextGenerator,
} from './generator.js';
import { runNameBatch } from './names.js';
import { describePlanTally } from './plans.js';
import { checkDeclaredCodes, errorCodes } from './refusals.js';
import { runRoutineBatch } from './routines.js';
import { ServerFailure } from './servers.js';

const wholeNumber = /^\d+$/;
const writesCounts = process.argv.includes('--write-counts');

const secondsSince = (start) => Math.round((Date.now() - start) / 1000);

const readOverride = (name, minimum, maximum) => {
  // biome-ignore lint/style/noProcessEnv: the environment overrides the seed and number of texts for an ad hoc local run
  const text = process.env[name];

  if (text === undefined || text === '') return null;

  const value = Number(text);

  if (!wholeNumber.test(text) || value < minimum || value > maximum)
    throw new RangeError(
      `${name} must be a whole number from ${minimum} to ${maximum}, not ${JSON.stringify(text)}`
    );

  return value;
};

const sumOf = (counts) =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

const valueColumnsOf = (tally) => ({
  answered: tally.answered,
  rejected: tally.rejected,
  intact: tally.intact,
  joined: tally.joined,
  'read as SQL': tally.readAsSql,
});

const valueFailureOf = (name, { intact, readAsSql }, isSampled) => {
  if (readAsSql > 0) return `${name} read ${readAsSql} values as SQL`;
  if (isSampled && intact === 0)
    return `no value came back from ${name}, so the batch checked nothing there`;

  return null;
};

const nameColumnsOf = (tally) => ({
  answered: tally.answered,
  rejected: tally.rejected,
  'names intact': tally.namesIntact,
  'names wrong': tally.namesWrong,
  'read as SQL': tally.readAsSql,
});

const nameFailureOf = (
  name,
  { rejected, namesIntact, namesWrong, readAsSql },
  isSampled
) => {
  if (readAsSql > 0) return `${name} read ${readAsSql} values as SQL`;
  if (namesWrong > 0)
    return `${name} answered ${namesWrong} queries with a column under another name than the one written at ??, or with another value than the column of that name holds`;
  if (rejected > 0)
    return `${name} rejected ${rejected} queries, though it accepts every name the batch writes when the name is written right`;
  if (isSampled && namesIntact === 0)
    return `no name came back from ${name}, so the batch checked nothing there`;

  return null;
};

const routineColumnsOf = (tally) => ({
  created: tally.created,
  rejected: tally.rejected,
  intact: tally.intact,
  'not lined up': tally.unaligned,
  'read differently': tally.readDifferently,
});

const routineFailureOf = (name, { intact, readDifferently }, isSampled) => {
  if (readDifferently > 0)
    return `${name} stored ${readDifferently} routines whose values changed how it read the body`;
  if (isSampled && intact === 0)
    return `no routine came back intact from ${name}, so the batch checked nothing there`;

  return null;
};

const seed = readOverride('JUDGE_SEED', 0, 2 ** 32 - 1);
const texts = readOverride('JUDGE_TEXTS', 1, Number.MAX_SAFE_INTEGER);
const isOverridden = seed !== null || texts !== null;
const valueBatch = {
  run: runBatch,
  columnsOf: valueColumnsOf,
  failureOf: valueFailureOf,
  formatsPerText: (batch) => batch.canaryKinds.length,
  answeredOf: (tally) => tally.answered,
  intactOf: (tally) => tally.intact,
  intactItems: 'values',
  formatFailuresOf: () => [],
};
const routineBatch = {
  run: runRoutineBatch,
  columnsOf: routineColumnsOf,
  failureOf: routineFailureOf,
  formatsPerText: () => 1,
  answeredOf: (tally) => tally.created,
  intactOf: (tally) => tally.intact,
  intactItems: 'routines',
  formatFailuresOf: () => [],
};
const nameBatch = {
  run: runNameBatch,
  columnsOf: nameColumnsOf,
  failureOf: nameFailureOf,
  formatsPerText: () => 1,
  answeredOf: (tally) => tally.answered,
  intactOf: (tally) => tally.namesIntact,
  intactItems: 'names',
  formatFailuresOf: ({ formatting, refusals }) =>
    [
      refusals.unexpected > 0
        ? `format refused ${refusals.unexpected} queries that it writes when it reads them right`
        : null,
      refusals.wrongCode > 0
        ? `format refused ${refusals.wrongCode} queries with another code than ${errorCodes.ambiguousSql}, each with a placeholder next to a name that holds a $ or before a dot right before a $`
        : null,
      refusals.missed > 0
        ? `format wrote or left unchanged ${refusals.missed} queries with a placeholder next to a name that holds a $ or before a dot right before a $, which it must refuse`
        : null,
      formatting.unchanged > 0
        ? `format left ${formatting.unchanged} queries unchanged, though each holds placeholders and values for them`
        : null,
    ].filter((failure) => failure !== null),
};
// Under this many texts, chance alone can take a server under its floor, or leave a batch nothing to check
const minimumTexts = 1000;
// A batch formats one query for each text and kind of canary, and its floors are, for each query it formats, the answers and the intact values or names that every server must return, whether format refuses the query, leaves it unchanged, or writes it wrong, or the server rejects it: each about three quarters of the lowest a server returns with the default seed and texts
const batches = [
  {
    ...valueBatch,
    title: 'format and servers in the default mode',
    seed: 11,
    total: 60_000,
    floors: { answered: 0.25, intact: 0.49 },
    sqlMode: undefined,
    serverModes: [],
    canaryKinds: ['quote', 'comment'],
    createTexts: (batchSeed) => createTextGenerator(batchSeed, false),
  },
  {
    ...valueBatch,
    title: 'noBackslashEscapes on servers with NO_BACKSLASH_ESCAPES',
    seed: 13,
    total: 20_000,
    floors: { answered: 0.26, intact: 0.48 },
    sqlMode: { noBackslashEscapes: true },
    serverModes: ['NO_BACKSLASH_ESCAPES'],
    canaryKinds: ['quote', 'backslash'],
    createTexts: (batchSeed) => createTextGenerator(batchSeed, true),
  },
  {
    ...valueBatch,
    title: 'noBackslashEscapes on servers in the default mode',
    seed: 14,
    total: 20_000,
    floors: { answered: 0.26, intact: 0.49 },
    sqlMode: { noBackslashEscapes: true },
    serverModes: [],
    canaryKinds: ['quote', 'backslash'],
    createTexts: (batchSeed) => createTextGenerator(batchSeed, true),
  },
  {
    ...valueBatch,
    title: 'more reversed comments in the default mode',
    seed: 15,
    total: 20_000,
    floors: { answered: 0.25, intact: 0.48 },
    sqlMode: undefined,
    serverModes: [],
    canaryKinds: ['quote', 'comment'],
    createTexts: (batchSeed) =>
      createTextGenerator(batchSeed, false, [
        '/*M!!50000',
        '/*M!!999999',
        '/*!!!50000',
        '/*!!5000',
      ]),
  },
  {
    ...routineBatch,
    title: 'routine bodies of dollar-quoted text on the servers that read it',
    seed: 17,
    total: 20_000,
    floors: { answered: 0.13, intact: 0.13 },
  },
  {
    ...valueBatch,
    title: 'ansiQuotes on servers with ANSI_QUOTES',
    seed: 19,
    total: 20_000,
    floors: { answered: 0.25, intact: 0.49 },
    sqlMode: { ansiQuotes: true },
    serverModes: ['ANSI_QUOTES'],
    canaryKinds: ['doubleQuote', 'comment'],
    createTexts: (batchSeed) => createAnsiQuotesTextGenerator(batchSeed, false),
  },
  {
    ...valueBatch,
    title:
      'ansiQuotes and noBackslashEscapes on servers with ANSI_QUOTES and NO_BACKSLASH_ESCAPES',
    seed: 21,
    total: 20_000,
    floors: { answered: 0.3, intact: 0.56 },
    sqlMode: { ansiQuotes: true, noBackslashEscapes: true },
    serverModes: ['ANSI_QUOTES', 'NO_BACKSLASH_ESCAPES'],
    canaryKinds: ['doubleQuote', 'backslash'],
    createTexts: (batchSeed) => createAnsiQuotesTextGenerator(batchSeed, true),
  },
  {
    ...nameBatch,
    title:
      'names at ?? read back by name, a third with unsafe.qualifiedNames, in the default mode',
    seed: 23,
    total: 20_000,
    floors: { answered: 0.67, intact: 0.67 },
  },
].map((batch) => ({
  ...batch,
  seed: seed ?? batch.seed,
  total: texts ?? batch.total,
}));

const percent = (share) => `${(share * 100).toFixed(1)}%`;

const floorFailuresOf = (batch, name, tally) => {
  const formatted = batch.total * batch.formatsPerText(batch);
  const answered = batch.answeredOf(tally);
  const intact = batch.intactOf(tally);

  return [
    Number.isFinite(answered) && answered >= batch.floors.answered * formatted
      ? null
      : `${name} answered ${answered} of the ${formatted} queries the batch formatted, ${percent(answered / formatted)}, under the batch's floor of ${percent(batch.floors.answered)}`,
    Number.isFinite(intact) && intact >= batch.floors.intact * formatted
      ? null
      : `${name} returned ${intact} ${batch.intactItems} intact for the ${formatted} queries the batch formatted, ${(intact / formatted).toFixed(3)} a query, under the batch's floor of ${batch.floors.intact} a query`,
  ];
};

const failuresOf = (batch, report) => {
  const { sessions, tallies, planTally } = report;
  const isSampled = batch.total >= minimumTexts;

  return [
    planTally.disagreed > 0 ? describePlanTally(planTally) : null,
    ...findInvalidCounts(countsOf(batch, report)).map(
      ({ key, value, expected }) => `${key} is ${value}, not ${expected}`
    ),
    ...batch.formatFailuresOf(report),
    ...sessions.flatMap(({ name }, index) => [
      ...(isSampled ? floorFailuresOf(batch, name, tallies[index]) : []),
      batch.failureOf(name, tallies[index], isSampled),
    ]),
  ]
    .filter((failure) => failure !== null)
    .map((failure) => `${batch.title}: ${failure}`);
};

const describeRefusals = (refused) => {
  const byCode = Object.entries(refused).filter(([, count]) => count > 0);

  return byCode.length === 0
    ? 'refused none'
    : `refused ${sumOf(refused)} (${byCode.map(([code, count]) => `${count} with ${code}`).join(', ')})`;
};

const printBatch = (batch, report, seconds) => {
  const { formatting, planTally, findings } = report;

  console.log(
    `\n${batch.title}: seed ${batch.seed}, ${batch.total} texts in ${seconds} seconds`
  );
  console.log(
    `format ${describeRefusals(formatting.refused)}, left ${formatting.unchanged} unchanged, and wrote ${formatting.written} queries`
  );
  console.log(describePlanTally(planTally));

  for (const disagreement of planTally.disagreements)
    console.log(JSON.stringify(disagreement));

  console.table(serverCountsOf(batch, report));

  for (const finding of findings) console.log(JSON.stringify(finding));
};

const stopOnSignal = (signal) => {
  process.exitCode = 128 + constants.signals[signal];
  removeServers()
    .catch((error) => console.error(error))
    .finally(() => process.exit());
};

/** Compares the counts with the ones pinned, and returns the lines that report each difference, or why the comparison could not run. */
const compareCounts = async (counts) => {
  const { pinned, problem } = await readPinned();

  if (problem !== undefined)
    return [
      `${problem}: create it from this run with ${pinCommand}, check that its counts are the ones this branch should give, and commit it`,
    ];

  const changes = findChangedCounts(pinned, counts);

  if (changes.length === 0) return [];

  return [
    `These counts differ from the ones ${countsName} pins:`,
    ...changes.map(
      ({ key, pinned: was, counted }) =>
        `  ${key}: ${was} pinned, ${counted} counted`
    ),
    `When the change is intended, pin the new counts with ${pinCommand} and commit them with it: the pull request must say why each count listed above moved`,
  ];
};

if (writesCounts && isOverridden)
  throw new Error(
    `${pinCommand} pins the counts of the default seeds and numbers of texts: run it without JUDGE_SEED and JUDGE_TEXTS`
  );

await checkDeclaredCodes();

const judgeStart = Date.now();
const failures = [];
const batchCounts = {};

process.once('SIGINT', stopOnSignal);
process.once('SIGTERM', stopOnSignal);

try {
  await startServers();

  for (const batch of batches) {
    const start = Date.now();
    const report = await batch.run(batch);

    printBatch(batch, report, secondsSince(start));
    failures.push(...failuresOf(batch, report));
    batchCounts[batch.title] = countsOf(batch, report);
  }
} catch (error) {
  if (error instanceof ServerFailure) await printContainers();

  throw error;
} finally {
  await removeServers();
}

console.log(`\nJudged in ${secondsSince(judgeStart)} seconds`);

if (writesCounts && failures.length > 0)
  failures.push(
    `The run failed, so the judge did not write ${countsName}: fix what the lines above report, then pin the counts with ${pinCommand}`
  );
else if (writesCounts) {
  await writeCounts(batchCounts);
  console.log(`\nWrote the counts of this run to ${countsName}`);
} else if (isOverridden)
  console.log(
    `\nJUDGE_SEED or JUDGE_TEXTS is set, so the judge does not compare its counts with the ones ${countsName} pins`
  );
else failures.push(...(await compareCounts(batchCounts)));

if (failures.length > 0) {
  console.error(`\n${failures.join('\n')}`);
  process.exitCode = 1;
}
