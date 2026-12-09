import type { QueryPlan } from '../../src/index.ts';
import { assert } from 'poku';
import { compile, format as formatQuery } from '../../src/index.ts';

type Outcome<Result> =
  | { readonly threw: false; readonly result: Result }
  | { readonly threw: true; readonly error: unknown };

const outcomeOf = <Result>(call: () => Result): Outcome<Result> => {
  try {
    return { threw: false, result: call() };
  } catch (error) {
    return { threw: true, error };
  }
};

const describeOutcome = (outcome: Outcome<unknown>): unknown => {
  if (!outcome.threw) return { written: outcome.result };
  if (!(outcome.error instanceof Error)) return { thrown: outcome.error };

  return {
    type: outcome.error.constructor,
    code: Reflect.get(outcome.error, 'code'),
    message: outcome.error.message,
  };
};

const assertSameOutcome = (
  sql: unknown,
  planned: Outcome<unknown>,
  formatted: Outcome<string>
): void =>
  assert.deepStrictEqual(
    { sql, outcome: describeOutcome(planned) },
    { sql, outcome: describeOutcome(formatted) }
  );

const hasValuesToWrite = (values: unknown): boolean =>
  Array.isArray(values) && values.length > 0;

/** With the same SQL, values, and options, a plan compiled once writes, or throws, what format does, each time it is used. Where format writes no value, it reads no option, so an error compile throws for the options has nothing to match. */
const assertPlanAgrees = (
  argumentList: unknown[],
  formatted: Outcome<string>
): void => {
  const [sql, values, options] = argumentList;
  const compiled = outcomeOf<QueryPlan>(() =>
    Reflect.apply(compile, undefined, [sql, options])
  );

  if (compiled.threw) {
    if (hasValuesToWrite(values)) assertSameOutcome(sql, compiled, formatted);

    return;
  }

  const plan = compiled.result;
  const firstUse = outcomeOf<string>(() =>
    Reflect.apply(plan.format, undefined, [values])
  );
  const secondUse = outcomeOf<string>(() =>
    Reflect.apply(plan.format, undefined, [values])
  );

  assertSameOutcome(sql, firstUse, formatted);
  assertSameOutcome(sql, secondUse, formatted);
};

/** The `format` the tests call: it also writes each call through `compile`, and fails when the plan writes or throws anything else. */
export const format: typeof formatQuery = (...argumentList: unknown[]) => {
  const formatted: Outcome<string> = outcomeOf(() =>
    Reflect.apply(formatQuery, undefined, argumentList)
  );

  if (argumentList.length <= 3) assertPlanAgrees(argumentList, formatted);
  if (formatted.threw) throw formatted.error;

  return formatted.result;
};
