import process from 'node:process';
import { sections } from './corpus.js';
import { findMissingHeadings } from './guide.js';
import { printReport } from './report.js';
import { checkCall, createTally } from './verdicts.js';

const secondsSince = (from) => ((performance.now() - from) / 1000).toFixed(1);

const start = performance.now();
const missingHeadings = await findMissingHeadings();
const tally = createTally();

for (const section of sections) {
  const sectionStart = performance.now();
  const callsBefore = tally.calls;

  section.run((args) => checkCall(tally, section.shape, args));

  console.log(
    `${section.title}: ${tally.calls - callsBefore} calls in ${secondsSince(sectionStart)} seconds`
  );
}

console.log();
printReport(tally);
console.log(`\nChecked in ${secondsSince(start)} seconds`);

for (const heading of missingHeadings)
  console.error(
    `\nMIGRATION.md has no heading "${heading}", which the check names as the entry that explains a change: restore the heading, or point the check at the entry that explains it now`
  );

const unexplained = Array.from(tally.unexplained.values()).reduce(
  (total, { count }) => total + count,
  0
);

if (unexplained > 0)
  console.error(
    `\n${unexplained} comparisons are unexplained: in each call listed above, 2.0 writes other SQL than 1.10.3, writes where 1.10.3 throws, or refuses for a reason MIGRATION.md does not explain`
  );

if (missingHeadings.length > 0 || unexplained > 0) process.exitCode = 1;
