import { readFile } from 'node:fs/promises';

const readWritten = (resultsFile) =>
  readFile(resultsFile, 'utf8').then(JSON.parse, (error) => {
    if (error.code === 'ENOENT') return;

    throw error;
  });

/** Reads which test files pass and which fail from what the check's reporter wrote, or the problem that keeps the check from telling. */
export const readResults = async (resultsFile) => {
  const written = await readWritten(resultsFile);

  if (written === undefined)
    return {
      problem:
        "MySQL2's suites ended without the results of the check's reporter, so the check cannot tell which test files failed: read the output above",
    };

  const { totals, files } = written;
  const passed = new Set(
    files.filter((file) => file.passed).map((file) => file.path)
  );
  const failed = new Set(
    files.filter((file) => !file.passed).map((file) => file.path)
  );

  if (passed.size !== totals.passed || failed.size !== totals.failed)
    return {
      problem: `Poku counted ${totals.passed} test files that pass and ${totals.failed} that fail, and the check's reporter received the results of ${passed.size} and ${failed.size}, so the check cannot tell which test files failed: check how MySQL2's Poku configuration picks the reporter of each suite`,
    };

  return { passed, failed };
};
