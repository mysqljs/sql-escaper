import { mkdtemp, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { stopCommands } from './commands.js';
import { readResults } from './report.js';
import {
  compareWithExpected,
  countByEntry,
  readExpectedFailures,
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

const describeFiles = (title, files) =>
  files.length === 0
    ? []
    : [
        `${title}\n${files
          .map(({ path, failures }) =>
            [
              `  ${path}`,
              ...failures.map((failure) => `    ${JSON.stringify(failure)}`),
            ].join('\n')
          )
          .join('\n')}`,
      ];

const describePaths = (title, paths) =>
  describeFiles(
    title,
    paths.map((path) => ({ path, failures: [] }))
  );

const findProblems = ({ expected, problems }, results) => {
  if (results === undefined)
    return [
      "The verdicts of MySQL2's test files above disagree with the totals Poku printed, so the check cannot tell which files failed: read the output above",
    ];

  const { added, gone, missing, unnamed } = compareWithExpected(
    expected,
    results
  );

  return [
    ...problems,
    ...describeFiles(
      `These failures on 2.x are not in ${listFile}: list each under the heading of the MIGRATION.md entry that explains it, as the check prints it here, or, when no entry does, fix the guide or 2.x`,
      added
    ),
    ...describeFiles(
      `These failures in ${listFile} no longer happen on 2.x: remove them from the list`,
      gone
    ),
    ...describePaths(
      `These test files did not run, and ${listFile} lists them: remove each one MySQL2 renamed or removed, and list the failures of its new name`,
      missing
    ),
    ...describePaths(
      'These test files fail, and Poku names no failed test, assertion, or error in them: read their output above',
      unnamed
    ),
  ];
};

const printExplanations = (expected) => {
  console.log('\nThe guide entries that explain each failure:');

  for (const { heading, failures, files } of countByEntry(expected))
    console.log(
      `  ${heading}: ${failures} failures in ${files} test ${files === 1 ? 'file' : 'files'}`
    );
};

const report = async ({ list, suite, serverVersion, run }) => {
  const results = await readResults(run.output, workDirectory);
  const problems = findProblems(list, results);

  if (verbose || problems.length > 0) console.log(run.output);
  if (results !== undefined)
    console.log(
      `MySQL2 ${suite.version} on 2.x, against server version ${serverVersion}: ${results.passed.size} test files pass, and ${results.failed.size} fail`
    );
  if (problems.length === 0) printExplanations(list.expected);

  console.log(`\nChecked in ${secondsSince(start)} seconds`);

  for (const problem of problems) console.error(`\n${problem}`);

  if (problems.length > 0) process.exitCode = 1;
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

  const serverVersion = await waitForServer(suite.clone);
  const run = await runSuite(suite, address);

  if (!stopping) await report({ list, suite, serverVersion, run });
} catch (error) {
  if (!stopping) throw error;
} finally {
  await removeAll();
}
