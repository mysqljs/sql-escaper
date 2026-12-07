import { createHash } from 'node:crypto';
import { findDocumentedChanges, findErrorEntry } from './guide.js';

/** Both refusals count apart by whether the error 2.0 throws carries a code of the package, which every entry of the guide promises. */
export const verdict = {
  same: 'same',
  bothRefuseCoded: 'both refuse, 2.0 with a code',
  bothRefuseUncoded: 'both refuse, 2.0 without a code',
  refusedAsGuided: 'refused as the guide explains',
  documentedChange: 'documented output change',
  unexplained: 'unexplained',
};

const examplesKept = 2;
const unexplainedKept = 10;
const codePrefix = 'ERR_SQL_ESCAPER_';
const digits = /\d+/g;
const digestChunk = 1 << 16;

const outcomeOf = (call) => {
  try {
    return { result: call(), error: undefined };
  } catch (error) {
    return { result: undefined, error };
  }
};

const isCoded = (error) =>
  error instanceof TypeError &&
  typeof error.code === 'string' &&
  error.code.startsWith(codePrefix);

const codeInBrackets = (error) =>
  error instanceof Error && error.code !== undefined
    ? ` [${String(error.code)}]`
    : '';

export const describeError = (error) =>
  error instanceof Error
    ? `${error.name}${codeInBrackets(error)}: ${error.message}`
    : `a thrown ${typeof error}`;

/** Judges one 2.0 call against the 1.x call it must match, by the table of verdicts. */
const judge = (shape, args, expected, after) => {
  if (after.error === undefined) {
    if (
      expected.error === undefined &&
      shape.same(expected.result, after.result)
    )
      return { verdict: verdict.same };

    return {
      verdict: verdict.unexplained,
      reason:
        expected.error === undefined
          ? '2.0 writes other SQL than 1.10.3'
          : '2.0 writes SQL where 1.10.3 throws',
    };
  }

  if (expected.error !== undefined)
    return {
      verdict: isCoded(after.error)
        ? verdict.bothRefuseCoded
        : verdict.bothRefuseUncoded,
    };

  if (!isCoded(after.error))
    return {
      verdict: verdict.unexplained,
      reason: `2.0 throws an error without a code of the package where 1.10.3 writes: ${describeError(after.error).replace(digits, 'N')}`,
    };

  const entry = findErrorEntry(shape, args, after.error);

  if (entry === undefined)
    return {
      verdict: verdict.unexplained,
      reason: `2.0 throws an error that no guide entry explains for ${shape.name}, where 1.10.3 writes: ${describeError(after.error).replace(digits, 'N')}`,
    };

  return { verdict: verdict.refusedAsGuided, headings: [entry.heading] };
};

/** Judges a 2.0 call that a documented change applies to: a verdict the call reaches on its own stands, and otherwise the restated 1.x call, which writes what the change's entry says 2.0 writes, must explain it. Only a call that writes what the restated call writes is a documented output change. */
const judgeChanged = (shape, args, { before, changes, restated }, after) => {
  const decision = judge(shape, args, before, after);

  if (decision.verdict !== verdict.unexplained) return decision;

  const restatedDecision = judge(shape, restated.args, restated.outcome, after);

  if (restatedDecision.verdict === verdict.unexplained) return decision;

  const headings = changes.map(({ heading }) => heading);

  if (restatedDecision.verdict === verdict.same)
    return { verdict: verdict.documentedChange, headings };

  const { verdict: refusal, headings: entries = [] } = restatedDecision;

  return { verdict: refusal, headings: [...entries, ...headings] };
};

const disagree = (shape, outcomes) => {
  const written = outcomes.filter(({ error }) => error === undefined);

  return written.some(({ result }) => !shape.same(result, written[0].result));
};

const createDigest = () => ({ pending: '', hash: createHash('sha256') });

export const createTally = () => ({
  calls: 0,
  checks: 0,
  byShape: new Map(),
  byVerdict: new Map(),
  byHeading: new Map(),
  unexplained: new Map(),
  digest: createDigest(),
});

/** Ends the digest of the comparisons since the last one ended: the verdict, the code of the error 2.0 throws, and the guide entries of each, in order. */
export const takeDigest = (tally) => {
  const { pending, hash } = tally.digest;

  tally.digest = createDigest();

  return hash.update(pending).digest('hex');
};

/** A refusal adds the code of its error, and not its message, which may be reworded. */
const addToDigest = (digest, { verdict: verdictName, headings }, error) => {
  digest.pending += `${verdictName}${codeInBrackets(error)}${headings === undefined ? '' : `: ${headings.join(', ')}`}\n`;

  if (digest.pending.length < digestChunk) return;

  digest.hash.update(digest.pending);
  digest.pending = '';
};

/** Keeps the smallest calls seen, each once, which make the shortest reproductions. */
const keepSmallest = (examples, limit, example) => {
  if (examples.length === limit && examples[limit - 1].size <= example.size)
    return;
  if (examples.some((kept) => kept.args === example.args)) return;

  const position = examples.findIndex((kept) => kept.size > example.size);

  if (position === -1) examples.push(example);
  else examples.splice(position, 0, example);

  if (examples.length > limit) examples.pop();
};

const countIn = (map, key, limit, example) => {
  let entry = map.get(key);

  if (entry === undefined) {
    entry = { count: 0, examples: [] };
    map.set(key, entry);
  }

  entry.count++;
  keepSmallest(entry.examples, limit, example);
};

const verdictsOfEntry = (tally, heading) => {
  let verdicts = tally.byHeading.get(heading);

  if (verdicts === undefined) {
    verdicts = new Map();
    tally.byHeading.set(heading, verdicts);
  }

  return verdicts;
};

const countForShape = (tally, shapeName, verdictName) => {
  let counts = tally.byShape.get(shapeName);

  if (counts === undefined) {
    counts = Object.fromEntries(
      Object.values(verdict).map((name) => [name, 0])
    );
    tally.byShape.set(shapeName, counts);
  }

  counts[verdictName]++;
};

const sizeOf = (args) =>
  Object.values(args).reduce((total, item) => total + item.size, 0);

const restate = (shape, args, changes) => {
  const call = changes.reduce((state, change) => change.restate(state), {
    args,
    dialect: 'v1',
  });

  return {
    ...call,
    outcome: outcomeOf(() => shape.v1(call.args, call.dialect)),
  };
};

/** Makes the 1.x call and each 2.0 call the guide translates it to, then counts the verdict of each 2.0 call. The reproductions of the call name `zone`, the time zone the process runs it in. */
export const checkCall = (tally, shape, args, zone) => {
  const before = outcomeOf(() => shape.v1(args, 'v1'));
  const outcomes = shape.forms.map((form) => outcomeOf(() => form.call(args)));
  const changes = findDocumentedChanges(shape, args);
  const restated =
    changes.length === 0 ? undefined : restate(shape, args, changes);
  const example = {
    size: sizeOf(args),
    zone,
    shape,
    args,
    before,
    restated,
    afterEach: shape.forms.map((form, index) => ({
      form,
      after: outcomes[index],
    })),
  };

  tally.calls++;

  for (let index = 0; index < outcomes.length; index++) {
    const decision =
      restated === undefined
        ? judge(shape, args, before, outcomes[index])
        : judgeChanged(
            shape,
            args,
            { before, changes, restated },
            outcomes[index]
          );

    tally.checks++;
    addToDigest(tally.digest, decision, outcomes[index].error);
    countForShape(tally, shape.name, decision.verdict);
    countIn(tally.byVerdict, decision.verdict, examplesKept, example);

    for (const heading of decision.headings ?? [])
      countIn(
        verdictsOfEntry(tally, heading),
        decision.verdict,
        examplesKept,
        example
      );

    if (decision.reason !== undefined)
      countIn(
        tally.unexplained,
        `${shape.name} through ${shape.forms[index].name}: ${decision.reason}`,
        unexplainedKept,
        example
      );
  }

  if (disagree(shape, outcomes))
    countIn(
      tally.unexplained,
      `${shape.name}: the 2.0 calls write different SQL from each other`,
      unexplainedKept,
      example
    );
};
