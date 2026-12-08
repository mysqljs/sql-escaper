import { readFile } from 'node:fs/promises';
import { readGuideHeadings } from '../headings.js';

const expectedFile = new URL('expected-failures.json', import.meta.url);
const colors = /\u001b\[[\d;]*m/g;
const fileVerdict = /^ (PASS|FAIL) {2}(\S+)$/gm;
const totals = /PASS › (\d+) +FAIL › (\d+)/;

const isListOfHeadings = (entries) =>
  Array.isArray(entries) &&
  entries.length > 0 &&
  entries.every((entry) => typeof entry === 'string');

/** Reads which test files fail on 2.x and the guide entries that explain each, and returns the problems with the list. */
export const readExpectedFailures = async () => {
  const expected = JSON.parse(await readFile(expectedFile, 'utf8'));
  const headings = await readGuideHeadings();
  const problems = Object.entries(expected).flatMap(([path, entries]) => {
    if (!isListOfHeadings(entries))
      return [
        `${path} names no guide entry: list the headings of MIGRATION.md that explain why it fails`,
      ];

    return entries
      .filter((entry) => !headings.has(entry))
      .map(
        (entry) =>
          `MIGRATION.md has no heading "${entry}", which explains why ${path} fails: restore the heading, or name the entry that explains it now`
      );
  });

  return { expected, problems };
};

/** Reads the verdict of each test file from Poku's compact report, or returns `undefined` when the verdicts it finds disagree with the totals it prints. */
export const readVerdicts = (output) => {
  const text = output.replace(colors, '');
  const verdicts = Array.from(text.matchAll(fileVerdict), (match) => ({
    passed: match[1] === 'PASS',
    path: match[2],
  }));
  const passed = new Set(
    verdicts.filter((verdict) => verdict.passed).map(({ path }) => path)
  );
  const failed = new Set(
    verdicts.filter((verdict) => !verdict.passed).map(({ path }) => path)
  );
  const printed = text.match(totals);

  if (
    printed === null ||
    Number(printed[1]) !== passed.size ||
    Number(printed[2]) !== failed.size
  )
    return;

  return { passed, failed };
};

/** Compares the verdicts with the list: a failure not listed, a listed file that passes, and a listed file that did not run each break it. */
export const compareWithExpected = (expected, { passed, failed }) => {
  const listed = Object.keys(expected);

  return {
    unexpected: Array.from(failed)
      .filter((path) => !Object.hasOwn(expected, path))
      .sort(),
    passing: listed.filter((path) => passed.has(path)),
    missing: listed.filter((path) => !(passed.has(path) || failed.has(path))),
  };
};

/** Counts the listed test files each guide entry explains. */
export const countByEntry = (expected) => {
  const named = Object.values(expected).flat();

  return Array.from(new Set(named), (entry) => [
    entry,
    named.filter((name) => name === entry).length,
  ]);
};
