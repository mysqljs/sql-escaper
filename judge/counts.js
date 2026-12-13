import { findChanged, isRecordOf, readPins, writePins } from './pins.js';

const countsFile = new URL('./counts.json', import.meta.url);
export const countsName = 'judge/counts.json';

export const pinCommand = '`bun run judge --write-counts`';

/** Counts and versions of servers, nested by batch, then by server or by what format and the plans did. */
const isPinned = (value) =>
  isRecordOf(
    value,
    (item) =>
      Number.isInteger(item) || typeof item === 'string' || isPinned(item)
  );

/** The texts a batch generated, what format and the plans did with them, and the version and counts of each server. */
export const countsOf = (
  batch,
  { formatting, planTally, sessions, tallies }
) => ({
  texts: batch.total,
  format: {
    refused: formatting.refused,
    unchanged: formatting.unchanged,
    written: formatting.written,
  },
  plans: {
    checked: planTally.checked,
    reused: planTally.reused,
    disagreed: planTally.disagreed,
  },
  ...Object.fromEntries(
    sessions.map(({ name, version }, index) => [
      name,
      { version, ...batch.columnsOf(tallies[index]) },
    ])
  ),
});

/** Each count by the names that lead to it, joined by commas: the batch, the server or what format and the plans did, and the count. */
const flatten = (counts, path) =>
  Object.entries(counts).flatMap(([name, value]) => {
    const key = path === undefined ? name : `${path}, ${name}`;

    return typeof value === 'object' ? flatten(value, key) : [[key, value]];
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
