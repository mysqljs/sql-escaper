import { readFile } from 'node:fs/promises';
import { readGuideHeadings } from '../headings.js';

const expectedFile = new URL('expected-failures.json', import.meta.url);

const isListOfFiles = (files) =>
  Array.isArray(files) &&
  files.length > 0 &&
  files.every((file) => typeof file === 'string');

/** Reads the test files that fail on 2.x, under the guide entries that explain their failures, and returns the problems with the list. */
export const readExpectedFailures = async () => {
  const expected = JSON.parse(await readFile(expectedFile, 'utf8'));
  const headings = await readGuideHeadings();
  const problems = Object.entries(expected).flatMap(([heading, files]) => [
    ...(headings.has(heading)
      ? []
      : [
          `MIGRATION.md has no heading "${heading}", which explains the failures of test files the list names: restore the heading, or list them under the entry that explains them now`,
        ]),
    ...(isListOfFiles(files)
      ? []
      : [
          `The list names no test file under "${heading}": list each file whose failures the entry explains, or remove the heading`,
        ]),
  ]);

  return { expected, problems };
};

/** Compares the test files that fail with the list: a failing file it does not name, and a listed file that passes or did not run, each break it. */
export const compareWithList = (expected, { passed, failed }) => {
  const listed = Array.from(new Set(Object.values(expected).flat())).sort();

  return {
    unlisted: Array.from(failed)
      .filter((path) => !listed.includes(path))
      .sort(),
    passing: listed.filter((path) => passed.has(path)),
    missing: listed.filter((path) => !(passed.has(path) || failed.has(path))),
  };
};
