import { readFile, writeFile } from 'node:fs/promises';
import { shapes } from './calls.js';
import { verdict } from './verdicts.js';

const countsFile = new URL('./counts.json', import.meta.url);
const verdictNames = Object.values(verdict);

const byName = (left, right) => (left < right ? -1 : 1);

const reachedCounts = (countOf) =>
  Object.fromEntries(
    verdictNames
      .map((name) => [name, countOf(name)])
      .filter(([, count]) => count > 0)
  );

/** The count of each verdict that each 1.x call and each guide entry reaches, leaving out the verdicts none reaches. */
export const countsOf = (tally) => ({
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
});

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

/** Returns each count that differs from the one the counts file pins. */
export const findChangedCounts = async (counts) => {
  const pinned = flatten(JSON.parse(await readFile(countsFile, 'utf8')));
  const counted = flatten(counts);

  return Array.from(new Set([...pinned.keys(), ...counted.keys()]), (key) => ({
    key,
    pinned: pinned.get(key) ?? 0,
    counted: counted.get(key) ?? 0,
  })).filter(({ pinned: before, counted: after }) => before !== after);
};

export const writeCounts = (counts) =>
  writeFile(countsFile, `${JSON.stringify(counts, null, 2)}\n`);
