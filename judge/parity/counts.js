import { readFile, writeFile } from 'node:fs/promises';
import { shapes } from './calls.js';
import { verdict } from './verdicts.js';

const countsFile = new URL('./counts.json', import.meta.url);
const verdictNames = Object.values(verdict);

const byName = (left, right) => (left < right ? -1 : 1);

const isRecordOf = (value, isItem) =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(isItem);

const isCount = (value) => Number.isInteger(value);

const isDigest = (value) => typeof value === 'string';

const isCountsByVerdict = (value) => isRecordOf(value, isCount);

const isDigestsByZone = (value) => isRecordOf(value, isDigest);

/** The shape the check writes: counts by call and by entry, each by verdict, and digests by section, each by zone. */
const isPinned = (value) =>
  isRecordOf(value, () => true) &&
  isRecordOf(value.calls, isCountsByVerdict) &&
  isRecordOf(value.entries, isCountsByVerdict) &&
  isRecordOf(value.digests, isDigestsByZone);

const reachedCounts = (countOf) =>
  Object.fromEntries(
    verdictNames
      .map((name) => [name, countOf(name)])
      .filter(([, count]) => count > 0)
  );

/** The count of each verdict that each 1.x call and each guide entry reaches, leaving out the verdicts none reaches, and the digest of each section of the corpus in each zone. */
export const countsOf = (tally, digests) => ({
  calls: Object.fromEntries(
    Object.values(shapes).map(({ name }) => [
      name,
      reachedCounts(
        (verdictName) => tally.byShape.get(name)?.[verdictName] ?? 0
      ),
    ])
  ),
  entries: Object.fromEntries(
    Array.from(tally.byHeading)
      .sort(([left], [right]) => byName(left, right))
      .map(([heading, verdicts]) => [
        heading,
        reachedCounts((verdictName) => verdicts.get(verdictName)?.count ?? 0),
      ])
  ),
  digests,
});

/** Reads what the counts file pins, or says why it cannot. */
export const readPinned = async () => {
  let text;

  try {
    text = await readFile(countsFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT')
      return { pinned: undefined, problem: 'parity/counts.json is missing' };

    throw error;
  }

  let pinned;

  try {
    pinned = JSON.parse(text);
  } catch {
    pinned = undefined;
  }

  return isPinned(pinned)
    ? { pinned, problem: undefined }
    : {
        pinned: undefined,
        problem:
          'parity/counts.json is not the JSON the check writes, with the counts by call and by entry and the digests by section',
      };
};

const flatten = ({ calls, entries }) =>
  new Map([
    ...Object.entries(calls).flatMap(([name, verdicts]) =>
      Object.entries(verdicts).map(([verdictName, count]) => [
        `${name}, ${verdictName}`,
        count,
      ])
    ),
    ...Object.entries(entries).flatMap(([heading, verdicts]) =>
      Object.entries(verdicts).map(([verdictName, count]) => [
        `"${heading}", ${verdictName}`,
        count,
      ])
    ),
  ]);

/** Returns each count that differs from the one pinned. */
export const findChangedCounts = (pinned, counts) => {
  const before = flatten(pinned);
  const after = flatten(counts);

  return Array.from(new Set([...before.keys(), ...after.keys()]), (key) => ({
    key,
    pinned: before.get(key) ?? 0,
    counted: after.get(key) ?? 0,
  })).filter(({ pinned: was, counted }) => was !== counted);
};

const flattenDigests = (digests) =>
  new Map(
    Object.entries(digests).flatMap(([section, zones]) =>
      Object.entries(zones).map(([zone, digest]) => [
        `${section}, with TZ=${zone}`,
        digest,
      ])
    )
  );

/** Returns each section and zone whose digest differs from the one pinned, or that only one side has. */
export const findMovedDigests = (pinned, counts) => {
  const before = flattenDigests(pinned.digests);
  const after = flattenDigests(counts.digests);

  return Array.from(new Set([...before.keys(), ...after.keys()])).filter(
    (key) => before.get(key) !== after.get(key)
  );
};

export const writeCounts = (counts) =>
  writeFile(countsFile, `${JSON.stringify(counts, null, 2)}\n`);
