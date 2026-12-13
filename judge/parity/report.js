import { describeError } from '../refusals.js';
import { shapes } from './calls.js';
import { documentedChanges } from './guide.js';
import { sourceOf } from './source.js';
import { verdict } from './verdicts.js';

const examplesPrinted = 2;

const resultSource = (result) => {
  try {
    return sourceOf(result);
  } catch {
    return Object.prototype.toString.call(result);
  }
};

const outcomeLine = (outcome) =>
  outcome.error === undefined
    ? `=> ${resultSource(outcome.result)}`
    : `throws ${describeError(outcome.error)}`;

const printExample = ({
  zone,
  shape,
  callArguments,
  before,
  restated,
  afterEach,
}) => {
  console.log(`    with TZ=${zone}`);
  console.log(`    1.x     ${shape.v1Source(callArguments, 'v1')}`);
  console.log(`            ${outcomeLine(before)}`);

  if (restated !== undefined) {
    console.log(
      `    1.x, restated as the documented change says: ${shape.v1Source(restated.callArguments, restated.dialect)}`
    );
    console.log(`            ${outcomeLine(restated.outcome)}`);
  }

  for (const { form, after } of afterEach) {
    console.log(`    2.x     ${form.source(callArguments)}`);
    console.log(`            ${outcomeLine(after)}`);
  }
};

/** Prints each example once, even when two calls of the corpus are written alike. */
const printExamples = (examples, limit) => {
  const printed = new Set();

  for (const example of examples.slice(0, limit)) {
    const call = example.shape.v1Source(example.callArguments, 'v1');

    if (printed.has(call)) continue;

    printed.add(call);
    printExample(example);
  }
};

const printTranslations = () => {
  console.log(
    'How each 1.x call is translated, by the guide entries it follows:'
  );

  for (const { name, translation } of Object.values(shapes))
    console.log(`  ${name}: ${translation}`);

  console.log(
    '\nDocumented output changes, each with the entry that documents it:'
  );

  for (const { heading, reason } of documentedChanges)
    console.log(`  "${heading}": ${reason}`);

  console.log();
};

const printCountsByShape = (tally) => {
  console.table(Object.fromEntries(tally.byShape));
  console.log(
    `${tally.calls} calls to 1.x, each compared with the 2.x calls the guide translates it to: ${tally.checks} comparisons`
  );
};

const printHeadings = (tally) => {
  console.log('\nGuide entries that explain a refusal or a documented change:');

  const entries = Array.from(tally.byHeading)
    .flatMap(([heading, verdicts]) =>
      Array.from(verdicts, ([name, counted]) => ({ heading, name, ...counted }))
    )
    .sort((left, right) => right.count - left.count);

  for (const { heading, name, count, examples } of entries) {
    console.log(`\n  "${heading}", ${name}: ${count}`);
    printExamples(examples, examplesPrinted);
  }
};

const printVerdictExamples = (tally) => {
  console.log('\nExamples of each verdict:');

  for (const name of Object.values(verdict)) {
    const entry = tally.byVerdict.get(name);

    if (entry === undefined || name === verdict.unexplained) continue;

    console.log(`\n  ${name}: ${entry.count}`);
    printExamples(entry.examples, examplesPrinted);
  }
};

const printUnexplained = (tally) => {
  if (tally.unexplained.size === 0) {
    console.log('\nNo call is unexplained.');

    return;
  }

  console.log(
    '\nUnexplained calls, by what differs, each with the smallest calls that reproduce it:'
  );

  for (const [reason, { count, examples }] of tally.unexplained) {
    console.log(`\n  ${count} x ${reason}`);
    printExamples(examples, examples.length);
  }
};

export const printSummary = (tally) => {
  printCountsByShape(tally);
  printUnexplained(tally);
};

export const printReport = (tally) => {
  printTranslations();
  printCountsByShape(tally);
  printHeadings(tally);
  printVerdictExamples(tally);
  printUnexplained(tally);
};
