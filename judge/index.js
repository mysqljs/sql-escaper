import { constants } from 'node:os';
import process from 'node:process';
import { runBatch } from './batch.js';
import { printContainers, removeServers, startServers } from './compose.js';
import { describePlanTally } from './plans.js';
import { ServerFailure } from './servers.js';

const wholeNumber = /^\d+$/;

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
const batches = [
  {
    title: 'format and servers in the default mode',
    seed: 11,
    total: 60_000,
    sqlMode: undefined,
    serversWithoutBackslashEscapes: false,
    canaryKinds: ['quote', 'comment'],
    extraOpeners: [],
  },
  {
    title: 'noBackslashEscapes on servers with NO_BACKSLASH_ESCAPES',
    seed: 13,
    total: 20_000,
    sqlMode: { noBackslashEscapes: true },
    serversWithoutBackslashEscapes: true,
    canaryKinds: ['quote', 'backslash'],
    extraOpeners: [],
  },
  {
    title: 'noBackslashEscapes on servers in the default mode',
    seed: 14,
    total: 20_000,
    sqlMode: { noBackslashEscapes: true },
    serversWithoutBackslashEscapes: false,
    canaryKinds: ['quote', 'backslash'],
    extraOpeners: [],
  },
  {
    title: 'more reversed comments in the default mode',
    seed: 15,
    total: 20_000,
    sqlMode: undefined,
    serversWithoutBackslashEscapes: false,
    canaryKinds: ['quote', 'comment'],
    extraOpeners: ['/*M!!50000', '/*M!!999999', '/*!!!50000', '/*!!5000'],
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
    const { intact, readAsSql } = tallies[index];

    if (readAsSql > 0)
      return [`${batch.title}: ${name} read ${readAsSql} values as SQL`];
    if (intact === 0)
      return [
        `${batch.title}: no value came back from ${name}, so the batch checked nothing there`,
      ];

    return [];
  }),
];

const printBatch = (batch, report, seconds) => {
  const { sessions, formatting, planTally, tallies, findings } = report;

  console.log(
    `\n${batch.title}: seed ${batch.seed}, ${batch.total} texts in ${seconds} seconds`
  );
  console.log(
    `format rejected ${formatting.rejected}, left ${formatting.unchanged} unchanged, and wrote ${formatting.written} queries`
  );
  console.log(describePlanTally(planTally));

  for (const disagreement of planTally.disagreements)
    console.log(JSON.stringify(disagreement));

  console.table(
    Object.fromEntries(
      sessions.map(({ name, version }, index) => {
        const tally = tallies[index];

        return [
          name,
          {
            version,
            answered: tally.answered,
            rejected: tally.rejected,
            intact: tally.intact,
            joined: tally.joined,
            'read as SQL': tally.readAsSql,
          },
        ];
      })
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

const judgeStart = Date.now();
const failures = [];

process.once('SIGINT', stopOnSignal);
process.once('SIGTERM', stopOnSignal);

try {
  await startServers();

  for (const batch of batches) {
    const start = Date.now();
    const report = await runBatch(batch);

    printBatch(batch, report, secondsSince(start));
    failures.push(...failuresOf(batch, report));
  }
} catch (error) {
  if (error instanceof ServerFailure) await printContainers();

  throw error;
} finally {
  await removeServers();
}

console.log(`\nJudged in ${secondsSince(judgeStart)} seconds`);

if (failures.length > 0) {
  console.error(`\n${failures.join('\n')}`);
  process.exitCode = 1;
}
