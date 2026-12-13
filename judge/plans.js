import { isDeepStrictEqual } from 'node:util';
import { compile, format } from '../lib/index.mjs';
import { expectString, refusalCodeOf } from './refusals.js';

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

/** Counts the calls checked against a plan, keeps the first ones where the plan writes or throws something other than format, and keeps, by key, the plans a caller asked to reuse for the last query it checked. */
export const createPlanTally = () => ({
  checked: 0,
  reused: 0,
  disagreed: 0,
  disagreements: [],
  plansQuery: undefined,
  plans: new Map(),
});

const keptPlan = (tally, key, sql, options) => {
  if (tally.plansQuery !== sql) {
    tally.plansQuery = sql;
    // Replaced, not cleared: clearing took the parity check 1.4 seconds longer on Bun
    tally.plans = new Map();
  }

  const kept = tally.plans.get(key);

  if (kept !== undefined) {
    tally.reused++;

    return kept;
  }

  const compiled = outcomeOf(() => compile(sql, options));

  tally.plans.set(key, compiled);

  return compiled;
};

/**
 * Returns a function that formats the query with each array of values as `format` does, and checks the call through a plan, compiled once after the first call to `format`.
 *
 * With a `key`, the plan is kept under it until a check given a key moves to another query, and every check given the same key and query until then reuses it: the key must stand for options that `format` reads the same way. Keeping the plans of every query took the parity check's peak memory from 200 MB to 1 GB.
 *
 * `format` reads no option where it writes no value: there, a refusal `compile` throws for the options has nothing to match, while an error without a code of the package is no refusal and counts as a disagreement.
 */
export const createPlanCheck = (tally, sql, options, key) => {
  let compiled;

  return (values) => {
    const formatted = outcomeOf(() => format(sql, values, options));

    expectString(formatted, 'format');

    if (compiled !== undefined) tally.reused++;
    else if (key === undefined)
      compiled = outcomeOf(() => compile(sql, options));
    else compiled = keptPlan(tally, key, sql, options);

    if (
      !compiled.threw ||
      hasValuesToWrite(values) ||
      refusalCodeOf(compiled.error) === undefined
    ) {
      const planned = compiled.threw
        ? compiled
        : outcomeOf(() => compiled.result.format(values));

      expectString(planned, 'the format of a plan from compile');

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
