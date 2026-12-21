import { constants } from 'node:os';
import process from 'node:process';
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
  createDollarTextGenerator,
  createTextGenerator,
  dollarOpeningTexts,
  noBackslashEscapesDefaultOpeningTexts,
  noBackslashEscapesOpeningTexts,
  openingWith,
} from './generator.js';
import { nameBatch } from './names.js';
import {
  comparedOf,
  parameterFailuresOf,
  printParameters,
} from './parameters.js';
import { describePlanTally } from './plans.js';
import { routineBatch } from './routines.js';
import { ServerFailure } from './servers.js';
import { valueBatch } from './values.js';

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

const seed = readOverride('JUDGE_SEED', 0, 2 ** 32 - 1);
const texts = readOverride('JUDGE_TEXTS', 1, Number.MAX_SAFE_INTEGER);
const isOverridden = seed !== null || texts !== null;
// Under this many texts, chance alone can take a server under its floor, or leave a batch nothing to check
const minimumTexts = 1000;
// Each floor is set about three quarters of a share reached with the default seed and texts, and for the batch of dollar signs, whose shares at 1,000 texts of another seed can fall to half of those of the default run, of the lowest share that 1,000 texts reached over 13 seeds for answered and intact and 34 seeds for the others: for answered and intact, the lowest share a server reaches of every query the batch formats, one for each text and kind of canary, for prepared, the share of texts every server prepares, and for compared, for format and for toPositional, the lowest share of texts a server prepares and that reader does not refuse
const batches = [
  {
    ...valueBatch,
    title: 'format and servers in the default mode',
    seed: 11,
    total: 60_000,
    floors: {
      answered: 0.25,
      intact: 0.49,
      prepared: 0.35,
      compared: { format: 0.35, toPositional: 0.35 },
    },
    sqlMode: undefined,
    serverModes: [],
    canaryKinds: ['quote', 'comment'],
    createTexts: (batchSeed) => createTextGenerator(batchSeed, false),
  },
  {
    ...valueBatch,
    title: 'noBackslashEscapes on servers with NO_BACKSLASH_ESCAPES',
    seed: 13,
    total: 20_000 + noBackslashEscapesOpeningTexts.length,
    floors: {
      answered: 0.26,
      intact: 0.48,
      prepared: 0.35,
      compared: { format: 0.3, toPositional: 0.33 },
    },
    sqlMode: { noBackslashEscapes: true },
    serverModes: ['NO_BACKSLASH_ESCAPES'],
    canaryKinds: ['quote', 'backslash'],
    createTexts: (batchSeed) =>
      openingWith(
        noBackslashEscapesOpeningTexts,
        createTextGenerator(batchSeed, true)
      ),
  },
  {
    ...valueBatch,
    title: 'noBackslashEscapes on servers in the default mode',
    seed: 14,
    total: 20_000 + noBackslashEscapesDefaultOpeningTexts.length,
    floors: {
      answered: 0.26,
      intact: 0.49,
      prepared: 0.31,
      compared: { format: 0.3, toPositional: 0.31 },
    },
    sqlMode: { noBackslashEscapes: true },
    serverModes: [],
    canaryKinds: ['quote', 'backslash'],
    createTexts: (batchSeed) =>
      openingWith(
        noBackslashEscapesDefaultOpeningTexts,
        createTextGenerator(batchSeed, true)
      ),
  },
  {
    ...valueBatch,
    title: 'more reversed comments in the default mode',
    seed: 15,
    total: 20_000,
    floors: {
      answered: 0.25,
      intact: 0.48,
      prepared: 0.32,
      compared: { format: 0.34, toPositional: 0.34 },
    },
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
    floors: {
      answered: 0.25,
      intact: 0.49,
      prepared: 0.34,
      compared: { format: 0.34, toPositional: 0.34 },
    },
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
    floors: {
      answered: 0.3,
      intact: 0.56,
      prepared: 0.35,
      compared: { format: 0.35, toPositional: 0.35 },
    },
    sqlMode: { ansiQuotes: true, noBackslashEscapes: true },
    serverModes: ['ANSI_QUOTES', 'NO_BACKSLASH_ESCAPES'],
    canaryKinds: ['doubleQuote', 'backslash'],
    createTexts: (batchSeed) => createAnsiQuotesTextGenerator(batchSeed, true),
  },
  {
    ...valueBatch,
    title: 'dollar signs among comments in the default mode',
    seed: 25,
    total: 20_000 + dollarOpeningTexts.length,
    floors: {
      answered: 0.016,
      intact: 0.01,
      prepared: 0.04,
      compared: { format: 0.019, toPositional: 0.025 },
    },
    sqlMode: undefined,
    serverModes: [],
    canaryKinds: ['quote', 'comment'],
    createTexts: (batchSeed) =>
      openingWith(dollarOpeningTexts, createDollarTextGenerator(batchSeed)),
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
    answered >= batch.floors.answered * formatted
      ? null
      : `${name} answered ${answered} of the ${formatted} queries the batch formatted, ${percent(answered / formatted)}, under the batch's floor of ${percent(batch.floors.answered)}`,
    intact >= batch.floors.intact * formatted
      ? null
      : `${name} returned ${intact} ${batch.intactItems} intact for the ${formatted} queries the batch formatted, ${(intact / formatted).toFixed(3)} a query, under the batch's floor of ${batch.floors.intact} a query`,
  ];
};

const preparedFloorFailureOf = (batch, { preparedByEveryServer }) =>
  preparedByEveryServer >= batch.floors.prepared * batch.total
    ? null
    : `every server prepared ${preparedByEveryServer} of the ${batch.total} texts the batch generated, ${percent(preparedByEveryServer / batch.total)}, under the batch's floor of ${percent(batch.floors.prepared)}`;

const comparedFloorFailuresOf = (batch, parameters) =>
  comparedOf(parameters).flatMap(({ name, compared }) =>
    Object.entries(compared).map(([reader, count]) =>
      count >= batch.floors.compared[reader] * batch.total
        ? null
        : `${name} prepared and ${reader} read ${count} of the ${batch.total} texts the batch generated, ${percent(count / batch.total)}, under the batch's floor of ${percent(batch.floors.compared[reader])} for ${reader}`
    )
  );

const parameterCheckFailuresOf = (batch, parameters, isSampled) => {
  if (parameters === undefined) return [];
  if (!isSampled) return parameterFailuresOf(parameters);

  return [
    ...parameterFailuresOf(parameters),
    preparedFloorFailureOf(batch, parameters),
    ...comparedFloorFailuresOf(batch, parameters),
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
    ...parameterCheckFailuresOf(batch, report.parameters, isSampled),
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
  const total = byCode.reduce((sum, [, count]) => sum + count, 0);

  return total === 0
    ? 'refused none'
    : `refused ${total} (${byCode.map(([code, count]) => `${count} with ${code}`).join(', ')})`;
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

  if (report.parameters !== undefined)
    printParameters(batch, report.parameters);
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

/** Pins the counts of a run that failed no other check, or compares them with the ones pinned, and returns the lines that report each failure. */
const pinOrCompareCounts = async (counts, failed) => {
  if (writesCounts && failed)
    return [
      `The run failed, so the judge did not write ${countsName}: fix what the lines above report, then pin the counts with ${pinCommand}`,
    ];

  if (writesCounts) {
    await writeCounts(counts);
    console.log(`\nWrote the counts of this run to ${countsName}`);

    return [];
  }

  if (isOverridden) {
    console.log(
      `\nJUDGE_SEED or JUDGE_TEXTS is set, so the judge does not compare its counts with the ones ${countsName} pins`
    );

    return [];
  }

  return compareCounts(counts);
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
failures.push(...(await pinOrCompareCounts(batchCounts, failures.length > 0)));

if (failures.length > 0) {
  console.error(`\n${failures.join('\n')}`);
  process.exitCode = 1;
}
