import { readFile } from 'node:fs/promises';
import { readGuideHeadings } from '../headings.js';

const listFile = new URL('expected-failures.json', import.meta.url);
const listPath = 'judge/mysql2/expected-failures.json';

const isListOfFiles = (files) =>
  Array.isArray(files) &&
  files.length > 0 &&
  files.every((file) => typeof file === 'string');

const describePaths = (title, paths) =>
  paths.length === 0
    ? []
    : [[title, ...paths.map((path) => `  ${path}`)].join('\n')];

/** Reads the test files that fail on 2.x, under the guide entries that explain their failures, and returns the problems with the list. */
export const readExpectedFailures = async () => {
  const expected = JSON.parse(await readFile(listFile, 'utf8'));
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

/** Compares the test files that fail with the list, and returns the problems: a failing file it does not name, and a listed file that passes or did not run, each break it. */
export const compareWithList = (expected, { passed, failed }) => {
  const listed = new Set(Object.values(expected).flat());
  const sortedListed = Array.from(listed).sort();
  const unlisted = Array.from(failed)
    .filter((path) => !listed.has(path))
    .sort();
  const passing = sortedListed.filter((path) => passed.has(path));
  const missing = sortedListed.filter(
    (path) => !(passed.has(path) || failed.has(path))
  );

  return [
    ...describePaths(
      `These test files fail on 2.x, and ${listPath} does not list them: list each under the heading of the MIGRATION.md entry that explains its failures, or, when no entry does, fix the guide or 2.x`,
      unlisted
    ),
    ...describePaths(
      `These test files pass on 2.x, and ${listPath} lists them: remove them from the list`,
      passing
    ),
    ...describePaths(
      `These test files did not run, and ${listPath} lists them: remove each one MySQL2 renamed or removed, and list its new name if it fails`,
      missing
    ),
  ];
};
