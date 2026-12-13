import process from 'node:process';
import { describePlanTally } from '../plans.js';
import { checkDeclaredCodes } from '../refusals.js';
import { planTally } from './calls.js';
import {
  countsOf,
  findChangedCounts,
  findMovedDigests,
  readPinned,
  writeCounts,
} from './counts.js';
import { findMissingHeadings } from './guide.js';
import { printReport, printSummary } from './report.js';
import { checkCall, createTally, takeDigest } from './verdicts.js';

/** Local time is UTC in the first zone, is off UTC by an offset that is not a whole number of hours in the second, and in the third is west of UTC, off by such an offset, and changes for daylight saving time, whatever the machine's zone. */
const zones = ['UTC', 'Asia/Kolkata', 'America/St_Johns'];
const writesCounts = process.argv.includes('--write-counts');
const verbose = process.argv.includes('--verbose');
const pinCommand = '`bun run parity --write-counts`';

const secondsSince = (from) => ((performance.now() - from) / 1000).toFixed(1);

const runIn = (zone) => {
  // biome-ignore lint/style/noProcessEnv: the runtime reads the zone of local time from TZ, even after it starts
  process.env.TZ = zone;
};

runIn(zones[0]);
await checkDeclaredCodes();

// The corpus builds its dates in local time as it loads.
const { sections } = await import('./corpus.js');
const start = performance.now();
const missingHeadings = await findMissingHeadings();
const tally = createTally();
const digests = Object.fromEntries(
  sections.map((section) => [section.title, {}])
);
const sectionLines = [];

for (const zone of zones) {
  runIn(zone);

  for (const section of sections) {
    const sectionStart = performance.now();
    const callsBefore = tally.calls;

    section.run((callArguments) =>
      checkCall(tally, section.shape, callArguments, zone)
    );
    digests[section.title][zone] = takeDigest(tally);

    sectionLines.push(
      `${section.title}, with TZ=${zone}: ${tally.calls - callsBefore} calls in ${secondsSince(sectionStart)} seconds`
    );
  }
}

const counts = countsOf(tally, digests);
const { pinned, problem } = writesCounts
  ? { pinned: undefined, problem: undefined }
  : await readPinned();
const changedCounts =
  pinned === undefined ? [] : findChangedCounts(pinned, counts);
const movedDigests =
  pinned === undefined ? [] : findMovedDigests(pinned, counts);
const unexplained = Array.from(tally.unexplained.values()).reduce(
  (total, { count }) => total + count,
  0
);
const failed =
  planTally.disagreed > 0 ||
  missingHeadings.length > 0 ||
  problem !== undefined ||
  changedCounts.length > 0 ||
  movedDigests.length > 0 ||
  unexplained > 0;

if (verbose || failed) {
  for (const line of sectionLines) console.log(line);

  console.log();
  printReport(tally);
} else printSummary(tally);

console.log(`\nChecked in ${secondsSince(start)} seconds`);
console.log(`\n${describePlanTally(planTally)}`);

for (const disagreement of planTally.disagreements)
  console.error(JSON.stringify(disagreement));

for (const heading of missingHeadings)
  console.error(
    `\nMIGRATION.md has no heading "${heading}", which the check names as the entry that explains a change: restore the heading, or point the check at the entry that explains it now`
  );

if (writesCounts) {
  await writeCounts(counts);
  console.log(
    '\nWrote the counts and digests of this run to parity/counts.json'
  );
}

if (problem !== undefined)
  console.error(
    `\n${problem}: create it from this run with ${pinCommand}, check that its counts are the ones this branch should give, and commit it`
  );

if (changedCounts.length > 0) {
  console.error(
    '\nThese counts differ from the ones parity/counts.json pins, so a call reaches another verdict or guide entry than before:'
  );

  for (const { key, pinned: was, counted } of changedCounts)
    console.error(`  ${key}: ${was} pinned, ${counted} counted`);
}

if (movedDigests.length > 0) {
  console.error(
    '\nIn these sections, a call reaches another verdict, guide entry, or error code than the digest parity/counts.json pins says, even where every count stays the same:'
  );

  for (const section of movedDigests) console.error(`  ${section}`);
}

if (changedCounts.length > 0 || movedDigests.length > 0)
  console.error(
    `\nWhen the change is intended, pin the new counts and digests with ${pinCommand} and commit them with it: the pull request must say why each count and each section listed above moved`
  );

if (unexplained > 0)
  console.error(
    `\n${unexplained} comparisons are unexplained: in each call listed above, 2.x writes other SQL than 1.x, writes where 1.x throws, or refuses for a reason MIGRATION.md does not explain`
  );

if (failed) process.exitCode = 1;
