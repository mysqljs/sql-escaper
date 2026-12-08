import { readFile } from 'node:fs/promises';
import { readGuideHeadings } from '../headings.js';

const expectedFile = new URL('expected-failures.json', import.meta.url);

const isListOfFailures = (failures) =>
  Array.isArray(failures) &&
  failures.length > 0 &&
  failures.every((failure) => typeof failure === 'string');

const listedFailuresOf = (entries) => Object.values(entries ?? {}).flat();

/** Reads the failures each test file shows on 2.x, under the guide entries that explain them, and returns the problems with the list. */
export const readExpectedFailures = async () => {
  const expected = JSON.parse(await readFile(expectedFile, 'utf8'));
  const headings = await readGuideHeadings();
  const problems = Object.entries(expected).flatMap(([path, entries]) =>
    Object.entries(entries).flatMap(([heading, failures]) => [
      ...(headings.has(heading)
        ? []
        : [
            `MIGRATION.md has no heading "${heading}", which explains failures of ${path}: restore the heading, or list them under the entry that explains them now`,
          ]),
      ...(isListOfFailures(failures)
        ? []
        : [
            `${path} lists no failure under "${heading}": list each failure the entry explains as the check prints it`,
          ]),
    ])
  );

  return { expected, problems };
};

const countOf = (items, wanted) =>
  items.filter((item) => item === wanted).length;

/** Returns each item of `items` that `other` does not hold as many times. */
const beyond = (items, other) =>
  Array.from(new Set(items)).flatMap((item) =>
    Array.from(
      { length: Math.max(0, countOf(items, item) - countOf(other, item)) },
      () => item
    )
  );

/** Compares the failures of each test file with the list: a failure it does not list, a listed one that no longer happens, a listed file that did not run, and a failed file with no failure to read each break it. */
export const compareWithExpected = (expected, { passed, failed, failures }) => {
  const listed = Object.keys(expected);
  const paths = Array.from(new Set([...failed, ...listed])).sort();
  const ran = paths.filter((path) => passed.has(path) || failed.has(path));
  const changes = ran.map((path) => {
    const reported = failures.get(path) ?? [];
    const pinned = listedFailuresOf(expected[path]);

    return {
      path,
      added: beyond(reported, pinned),
      gone: beyond(pinned, reported),
    };
  });

  return {
    added: changes
      .filter(({ added }) => added.length > 0)
      .map(({ path, added }) => ({ path, failures: added })),
    gone: changes
      .filter(({ gone }) => gone.length > 0)
      .map(({ path, gone }) => ({ path, failures: gone })),
    missing: listed.filter((path) => !ran.includes(path)),
    unnamed: Array.from(failed).filter(
      (path) => (failures.get(path) ?? []).length === 0
    ),
  };
};

/** Counts the listed failures and test files each guide entry explains. */
export const countByEntry = (expected) => {
  const pairs = Object.values(expected).flatMap((entries) =>
    Object.entries(entries)
  );
  const headings = Array.from(new Set(pairs.map(([heading]) => heading)));

  return headings.map((heading) => {
    const own = pairs.filter(([named]) => named === heading);

    return {
      heading,
      files: own.length,
      failures: own.reduce((total, [, failures]) => total + failures.length, 0),
    };
  });
};
