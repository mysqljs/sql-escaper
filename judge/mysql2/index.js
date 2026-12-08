import { mkdtemp, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { stopCommands } from './commands.js';
import { compareWithList, readExpectedFailures } from './expected-failures.js';
import { readResults } from './results.js';
import { address, removeServer, startServer, waitForServer } from './server.js';
import { prepareSuite, runSuite } from './suite.js';

const verbose = process.argv.includes('--verbose');
const workDirectory = await mkdtemp(join(tmpdir(), 'sql-escaper-mysql2-'));
let removeStartedServer = () => Promise.resolve();
let removal;
let stopping = false;

/** Stops what still runs, then removes the server and the work folder, once however many times the check ends. */
const removeAll = () => {
  removal ??= stopCommands()
    .then(removeStartedServer)
    .finally(() => rm(workDirectory, { recursive: true, force: true }));

  return removal;
};

const stopOnSignal = (signal) => {
  if (stopping) return;

  stopping = true;
  process.exitCode = 128 + constants.signals[signal];
  removeAll()
    .catch((error) => console.error(error))
    .finally(() => process.exit());
};

const describeExplanations = (expected) =>
  [
    '\nThe guide entries that explain the failures of each test file:',
    ...Object.entries(expected).flatMap(([heading, paths]) => [
      `  ${heading}:`,
      ...paths.map((path) => `    ${path}`),
    ]),
  ].join('\n');

const report = async ({ list, suite, serverVersion, run }) => {
  const results = await readResults(suite.resultsFile);
  const problems = [
    ...list.problems,
    ...(results.problem === undefined
      ? compareWithList(list.expected, results)
      : [results.problem]),
  ];

  if (verbose || problems.length > 0) console.log(run.output);
  if (results.problem === undefined)
    console.log(
      `MySQL2 ${suite.version} on 2.x, against server version ${serverVersion}: ${results.passed.size} test files pass, and ${results.failed.size} fail`
    );
  if (problems.length === 0) {
    console.log(describeExplanations(list.expected));
    return;
  }

  console.error(problems.map((problem) => `\n${problem}`).join('\n'));
  process.exitCode = 1;
};

process.on('SIGINT', stopOnSignal);
process.on('SIGTERM', stopOnSignal);

try {
  const list = await readExpectedFailures();
  const suite = await prepareSuite(workDirectory);
  const serverStart = startServer(suite.clone);

  removeStartedServer = () =>
    serverStart.catch(() => undefined).then(() => removeServer(suite.clone));

  await serverStart;

  const serverVersion = await waitForServer();
  const run = await runSuite(suite, address);

  if (!stopping) await report({ list, suite, serverVersion, run });
} catch (error) {
  if (!stopping) throw error;
} finally {
  await removeAll();
}
