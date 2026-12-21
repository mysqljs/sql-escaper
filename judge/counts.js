import { parameterCountsOf } from './parameters.js';
import { findChanged, isRecordOf, readPins, writePins } from './pins.js';

const countsFile = new URL('./counts.json', import.meta.url);
export const countsName = 'judge/counts.json';
export const pinCommand = '`bun run judge --write-counts`';
const versionRule = {
  accepts: (value) => typeof value === 'string',
  expected: 'a string',
};
const countRule = {
  accepts: (value) => Number.isInteger(value) && value >= 0,
  expected: 'a whole number',
};

/** Counts and versions of servers, nested by batch, then by server or by what format and the plans did, and for the parameters, by server, reader, and kind. */
const isPinned = (value) =>
  isRecordOf(
    value,
    (item) =>
      Number.isInteger(item) || typeof item === 'string' || isPinned(item)
  );

/** The version and the counts of each server, as the judge prints and pins them. */
export const serverCountsOf = (batch, { sessions, tallies }) =>
  Object.fromEntries(
    sessions.map(({ name, version }, index) => [
      name,
      { version, ...batch.columnsOf(tallies[index]) },
    ])
  );

/** The texts a batch generated, what format and the plans did with them, the version and counts of each server, and, in a batch of values, how the parameters the package reads compare with those each server reads. */
export const countsOf = (batch, report) => ({
  texts: batch.total,
  format: {
    refused: report.formatting.refused,
    unchanged: report.formatting.unchanged,
    written: report.formatting.written,
  },
  plans: {
    checked: report.planTally.checked,
    reused: report.planTally.reused,
    disagreed: report.planTally.disagreed,
  },
  ...serverCountsOf(batch, report),
  ...(report.parameters === undefined
    ? {}
    : { parameters: parameterCountsOf(report.parameters) }),
});

/** Each count by the names that lead to it, joined by commas: the batch, then the server or what format and the plans did, or the parameters and their server, reader, and kind, and the count. */
const flatten = (counts, path) =>
  Object.entries(counts).flatMap(([name, value]) => {
    const key = path === undefined ? name : `${path}, ${name}`;

    return typeof value === 'object' ? flatten(value, key) : [[key, value]];
  });

/** Each count that is not a whole number and each version that is not a string, with the names that lead to it, its value, and what it must be. */
export const findInvalidCounts = (counts) =>
  flatten(counts).flatMap(([key, value]) => {
    const rule = key.endsWith(', version') ? versionRule : countRule;

    return rule.accepts(value) ? [] : [{ key, value, expected: rule.expected }];
  });

export const readPinned = () =>
  readPins(
    countsFile,
    countsName,
    isPinned,
    'the JSON the judge writes, with the counts of each batch and server'
  );

/** Returns each count or version that differs from the one pinned. */
export const findChangedCounts = (pinned, counts) =>
  findChanged(new Map(flatten(pinned)), new Map(flatten(counts)), 'none');

export const writeCounts = (counts) => writePins(countsFile, counts);
