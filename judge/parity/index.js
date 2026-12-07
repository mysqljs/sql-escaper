import process from 'node:process';
import { countsOf, findChangedCounts, writeCounts } from './counts.js';
import { findMissingHeadings } from './guide.js';
import { printReport } from './report.js';
import { checkCall, createTally } from './verdicts.js';

/** Local time is UTC in the first zone, and in the second is off UTC by an offset that is not a whole number of hours, whatever the machine's zone. */
const zones = ['UTC', 'Asia/Kolkata'];
const writesCounts = process.argv.includes('--write-counts');

const secondsSince = (from) => ((performance.now() - from) / 1000).toFixed(1);

const runIn = (zone) => {
  // biome-ignore lint/style/noProcessEnv: the runtime reads the zone of local time from TZ, even after it starts
  process.env.TZ = zone;
};

runIn(zones[0]);

// The corpus builds its dates in local time as it loads.
const { sections } = await import('./corpus.js');
const start = performance.now();
const missingHeadings = await findMissingHeadings();
const tally = createTally();

for (const zone of zones) {
  runIn(zone);

  for (const section of sections) {
    const sectionStart = performance.now();
    const callsBefore = tally.calls;

    section.run((args) => checkCall(tally, section.shape, args, zone));

    console.log(
      `${section.title}, with TZ=${zone}: ${tally.calls - callsBefore} calls in ${secondsSince(sectionStart)} seconds`
    );
  }
}

console.log();
printReport(tally);
console.log(`\nChecked in ${secondsSince(start)} seconds`);

for (const heading of missingHeadings)
  console.error(
    `\nMIGRATION.md has no heading "${heading}", which the check names as the entry that explains a change: restore the heading, or point the check at the entry that explains it now`
  );

const counts = countsOf(tally);
const changedCounts = writesCounts ? [] : await findChangedCounts(counts);

if (writesCounts) {
  await writeCounts(counts);
  console.log('\nWrote the counts of this run to parity/counts.json');
}

if (changedCounts.length > 0) {
  console.error(
    '\nThese counts differ from the ones parity/counts.json pins, so a call reaches another verdict or guide entry than before:'
  );

  for (const { key, pinned, counted } of changedCounts)
    console.error(`  ${key}: ${pinned} pinned, ${counted} counted`);

  console.error(
    'When the change is intended, pin the new counts with `bun run parity --write-counts` and commit them with it'
  );
}

const unexplained = Array.from(tally.unexplained.values()).reduce(
  (total, { count }) => total + count,
  0
);

if (unexplained > 0)
  console.error(
    `\n${unexplained} comparisons are unexplained: in each call listed above, 2.0 writes other SQL than 1.10.3, writes where 1.10.3 throws, or refuses for a reason MIGRATION.md does not explain`
  );

if (missingHeadings.length > 0 || changedCounts.length > 0 || unexplained > 0)
  process.exitCode = 1;
