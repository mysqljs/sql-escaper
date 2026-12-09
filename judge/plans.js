import { isDeepStrictEqual } from 'node:util';
import { format, prepare } from '../lib/index.mjs';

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

  const prepared = outcomeOf(() => prepare(sql, options));
  let plans = tally.plans.get(key);

  if (plans === undefined) {
    plans = new Map();
    tally.plans.set(key, plans);
  }

  plans.set(sql, prepared);

  return prepared;
};

/**
 * Returns a function that formats the query with each array of values as `format` does, and checks the call through a plan, prepared once after the first call to `format`.
 *
 * With a `key`, the plan is kept under it and the query, and every check given the same key and query reuses it: the key must stand for options that `format` reads the same way.
 *
 * Where `format` writes no value, it reads no option, so an error `prepare` throws for the options has nothing to match.
 */
export const preparePlanCheck = (tally, sql, options, key) => {
  let prepared;

  return (values) => {
    const formatted = outcomeOf(() => format(sql, values, options));

    if (prepared !== undefined) tally.reused++;
    else if (key === undefined)
      prepared = outcomeOf(() => prepare(sql, options));
    else prepared = keptPlan(tally, key, sql, options);

    if (!prepared.threw || hasValuesToWrite(values)) {
      const planned = prepared.threw
        ? prepared
        : outcomeOf(() => prepared.result.format(values));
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
    ? `prepare gave plans that wrote what format writes, or threw the same error, on all ${checked} calls, ${reused} of them through a plan used before`
    : `prepare gave plans that disagreed with format on ${disagreed} of ${checked} calls`;
