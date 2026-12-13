import { constants } from 'node:os';
import process from 'node:process';
import { runBatch } from './batch.js';
import { printContainers, removeServers, startServers } from './compose.js';
import {
  countsName,
  countsOf,
  findChangedCounts,
  pinCommand,
  readPinned,
  writeCounts,
} from './counts.js';
import {
  createAnsiQuotesTextGenerator,
  createNameTextGenerator,
  createTextGenerator,
} from './generator.js';
import { describePlanTally } from './plans.js';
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

const valueColumnsOf = (tally) => ({
  answered: tally.answered,
  rejected: tally.rejected,
  intact: tally.intact,
  joined: tally.joined,
  'read as SQL': tally.readAsSql,
});

const valueFailureOf = (name, { intact, readAsSql }) => {
  if (readAsSql > 0) return `${name} read ${readAsSql} values as SQL`;
  if (intact === 0)
    return `no value came back from ${name}, so the batch checked nothing there`;

  return null;
};

const nameColumnsOf = (tally) => ({
  ...valueColumnsOf(tally),
  'names intact': tally.namesIntact,
});

const nameFailureOf = (name, tally) =>
  valueFailureOf(name, tally) ??
  (tally.namesIntact === 0
    ? `no name came back intact from ${name}, so the batch checked no name there`
    : null);

const routineColumnsOf = (tally) => ({
  created: tally.created,
  rejected: tally.rejected,
  intact: tally.intact,
  'not lined up': tally.unaligned,
  'read differently': tally.readDifferently,
});

const routineFailureOf = (name, { intact, readDifferently }) => {
  if (readDifferently > 0)
    return `${name} stored ${readDifferently} routines whose values changed how it read the body`;
  if (intact === 0)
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
  readsNames: false,
};
const batches = [
  {
    ...valueBatch,
    title: 'format and servers in the default mode',
    seed: 11,
    total: 60_000,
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
    run: runRoutineBatch,
    columnsOf: routineColumnsOf,
    failureOf: routineFailureOf,
    title: 'routine bodies of dollar-quoted text on the servers that read it',
    seed: 17,
    total: 20_000,
  },
  {
    ...valueBatch,
    title: 'ansiQuotes on servers with ANSI_QUOTES',
    seed: 19,
    total: 20_000,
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
    sqlMode: { ansiQuotes: true, noBackslashEscapes: true },
    serverModes: ['ANSI_QUOTES', 'NO_BACKSLASH_ESCAPES'],
    canaryKinds: ['doubleQuote', 'backslash'],
    createTexts: (batchSeed) => createAnsiQuotesTextGenerator(batchSeed, true),
  },
  {
    ...valueBatch,
    columnsOf: nameColumnsOf,
    failureOf: nameFailureOf,
    readsNames: true,
    title: 'names at ?? in the default mode',
    seed: 23,
    total: 20_000,
    sqlMode: undefined,
    serverModes: [],
    canaryKinds: ['name'],
    createTexts: createNameTextGenerator,
  },
].map((batch) => ({
  ...batch,
  seed: seed ?? batch.seed,
  total: texts ?? batch.total,
}));

const failuresOf = (batch, { sessions, tallies, planTally }) => [
  ...(planTally.disagreed > 0
    ? [`${batch.title}: ${describePlanTally(planTally)}`]
    : []),
  ...sessions.flatMap(({ name }, index) => {
    const failure = batch.failureOf(name, tallies[index]);

    return failure === null ? [] : [`${batch.title}: ${failure}`];
  }),
];

const describeRefusals = (refused) => {
  const byCode = Object.entries(refused).filter(([, count]) => count > 0);
  const total = byCode.reduce((sum, [, count]) => sum + count, 0);

  return byCode.length === 0
    ? 'refused none'
    : `refused ${total} (${byCode.map(([code, count]) => `${count} with ${code}`).join(', ')})`;
};

const printBatch = (batch, report, seconds) => {
  const { sessions, formatting, planTally, tallies, findings } = report;

  console.log(
    `\n${batch.title}: seed ${batch.seed}, ${batch.total} texts in ${seconds} seconds`
  );
  console.log(
    `format ${describeRefusals(formatting.refused)}, left ${formatting.unchanged} unchanged, and wrote ${formatting.written} queries`
  );
  console.log(describePlanTally(planTally));

  for (const disagreement of planTally.disagreements)
    console.log(JSON.stringify(disagreement));

  console.table(
    Object.fromEntries(
      sessions.map(({ name, version }, index) => [
        name,
        { version, ...batch.columnsOf(tallies[index]) },
      ])
    )
  );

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

if (writesCounts) {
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
