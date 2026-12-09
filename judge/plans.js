import { isDeepStrictEqual } from 'node:util';
import { compile, format } from '../lib/index.mjs';

const disagreementsKept = 10;

const outcomeOf = (call) => {
  try {
    return { threw: false, result: call() };
  } catch (error) {
    return { threw: true, error };
  }
};

const describeOutcome = (outcome) => {
  if (!outcome.threw) return { written: outcome.result };
  if (!(outcome.error instanceof Error))
    return { thrown: typeof outcome.error };

  return {
    type: outcome.error.constructor.name,
    code: outcome.error.code,
    message: outcome.error.message,
  };
};

const hasValuesToWrite = (values) => Array.isArray(values) && values.length > 0;

/** Counts the calls checked against a plan, keeps the first ones where the plan writes or throws something other than format, and keeps the plans a caller asked to reuse, by key and query. */
export const createPlanTally = () => ({
  checked: 0,
  reused: 0,
  disagreed: 0,
  disagreements: [],
  plans: new Map(),
});

const keptPlan = (tally, key, sql, options) => {
  const kept = tally.plans.get(key)?.get(sql);

  if (kept !== undefined) {
    tally.reused++;

    return kept;
  }

  const compiled = outcomeOf(() => compile(sql, options));
  let plans = tally.plans.get(key);

  if (plans === undefined) {
    plans = new Map();
    tally.plans.set(key, plans);
  }

  plans.set(sql, compiled);

  return compiled;
};

/**
 * Returns a function that formats the query with each array of values as `format` does, and checks the call through a plan, compiled once after the first call to `format`.
 *
 * With a `key`, the plan is kept under it and the query, and every check given the same key and query reuses it: the key must stand for options that `format` reads the same way.
 *
 * Where `format` writes no value, it reads no option, so an error `compile` throws for the options has nothing to match.
 */
export const compilePlanCheck = (tally, sql, options, key) => {
  let compiled;

  return (values) => {
    const formatted = outcomeOf(() => format(sql, values, options));

    if (compiled !== undefined) tally.reused++;
    else if (key === undefined)
      compiled = outcomeOf(() => compile(sql, options));
    else compiled = keptPlan(tally, key, sql, options);

    if (!compiled.threw || hasValuesToWrite(values)) {
      const planned = compiled.threw
        ? compiled
        : outcomeOf(() => compiled.result.format(values));
      const fromPlan = describeOutcome(planned);
      const fromFormat = describeOutcome(formatted);

      tally.checked++;

      if (!isDeepStrictEqual(fromPlan, fromFormat)) {
        tally.disagreed++;

        if (tally.disagreements.length < disagreementsKept)
          tally.disagreements.push({ sql, fromPlan, fromFormat });
      }
    }

    if (formatted.threw) throw formatted.error;

    return formatted.result;
  };
};

export const describePlanTally = ({ checked, reused, disagreed }) =>
  disagreed === 0
    ? `compile gave plans that wrote what format writes, or threw the same error, on all ${checked} calls, ${reused} of them through a plan used before`
    : `compile gave plans that disagreed with format on ${disagreed} of ${checked} calls`;
