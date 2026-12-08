import { mkdtemp, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import {
  compareWithExpected,
  countByEntry,
  readExpectedFailures,
  readVerdicts,
} from './results.js';
import { address, removeServer, startServer, waitForServer } from './server.js';
import { prepareSuite, runSuite } from './suite.js';

const verbose = process.argv.includes('--verbose');
const listFile = 'judge/mysql2/expected-failures.json';
const start = Date.now();
const workDirectory = await mkdtemp(join(tmpdir(), 'sql-escaper-mysql2-'));
let removeStartedServer = () => Promise.resolve();
let removal;
let stopping = false;

const secondsSince = (from) => Math.round((Date.now() - from) / 1000);

const removeAll = () => {
  removal ??= removeStartedServer().finally(() =>
    rm(workDirectory, { recursive: true, force: true })
  );

  return removal;
};

const stopOnSignal = (signal) => {
  stopping = true;
  process.exitCode = 128 + constants.signals[signal];
  removeAll()
    .catch((error) => console.error(error))
    .finally(() => process.exit());
};

const describePaths = (title, paths) =>
  paths.length === 0
    ? []
    : [`${title}\n${paths.map((path) => `  ${path}`).join('\n')}`];

const findProblems = ({ expected, problems }, verdicts) => {
  if (verdicts === undefined)
    return [
      "The verdicts of MySQL2's test files above disagree with the totals Poku printed, so the check cannot tell which files failed: read the output above",
    ];

  const { unexpected, passing, missing } = compareWithExpected(
    expected,
    verdicts
  );

  return [
    ...problems,
    ...describePaths(
      `These test files fail on 2.x, and ${listFile} does not list them: list each with the headings of MIGRATION.md that explain why it fails, or, when no entry does, fix the guide or 2.x`,
      unexpected
    ),
    ...describePaths(
      `These test files pass on 2.x, and ${listFile} lists them as failing: remove them from the list`,
      passing
    ),
    ...describePaths(
      `These test files did not run, and ${listFile} lists them: remove each one MySQL2 renamed or removed, and list its new name if it fails`,
      missing
    ),
  ];
};

const printExplanations = (expected) => {
  console.log('\nThe guide entries that explain them, with their test files:');

  for (const [entry, count] of countByEntry(expected))
    console.log(`  ${entry}: ${count}`);
};

const report = ({ list, suite, serverVersion, run }) => {
  const verdicts = readVerdicts(run.output);
  const problems = findProblems(list, verdicts);

  if (verbose || problems.length > 0) console.log(run.output);
  if (verdicts !== undefined)
    console.log(
      `MySQL2 ${suite.version} on 2.x, against the server ${serverVersion}: ${verdicts.passed.size} test files pass, and ${verdicts.failed.size} fail`
    );
  if (problems.length === 0) printExplanations(list.expected);

  console.log(`\nChecked in ${secondsSince(start)} seconds`);

  for (const problem of problems) console.error(`\n${problem}`);

  if (problems.length > 0) process.exitCode = 1;
};

process.once('SIGINT', stopOnSignal);
process.once('SIGTERM', stopOnSignal);

try {
  const list = await readExpectedFailures();
  const suite = await prepareSuite(workDirectory);
  const serverStart = startServer(suite.clone);

  removeStartedServer = () =>
    serverStart.catch(() => undefined).then(() => removeServer(suite.clone));

  await serverStart;

  const serverVersion = await waitForServer(suite.clone);
  const run = await runSuite(suite, address);

  if (!stopping) report({ list, suite, serverVersion, run });
} catch (error) {
  if (!stopping) throw error;
} finally {
  await removeAll();
}
