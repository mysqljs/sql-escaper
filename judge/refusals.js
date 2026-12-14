// The build exports no value that holds them
export const errorCodes = {
  ambiguousSql: 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL',
  invalidArgument: 'ERR_SQL_ESCAPER_INVALID_ARGUMENT',
  invalidValue: 'ERR_SQL_ESCAPER_INVALID_VALUE',
};

const codes = Object.values(errorCodes);

/** The code of an error the package throws to refuse a call, or undefined for any other error, such as one the engine throws from a bug. */
export const refusalCodeOf = (error) =>
  error instanceof TypeError && codes.includes(error.code)
    ? error.code
    : undefined;

export const codeInBrackets = (error) =>
  error instanceof Error && error.code !== undefined
    ? ` [${String(error.code)}]`
    : '';

export const describeError = (error) =>
  error instanceof Error
    ? `${error.name}${codeInBrackets(error)}: ${error.message}`
    : `a thrown ${typeof error}`;

/** A call to format, to the format of a plan, or to toPositional that returned something other than what the judge reads. */
class UnexpectedResultError extends Error {}

const describeReturned = (value) =>
  value === undefined || value === null
    ? String(value)
    : `a value of type ${typeof value}`;

/** Throws an `UnexpectedResultError` that names the caller, unless the outcome is a string or an error. */
export const expectString = (outcome, caller) => {
  if (!outcome.threw && typeof outcome.result !== 'string')
    throw new UnexpectedResultError(
      `${caller} returned ${describeReturned(outcome.result)}, where the judge reads only a string`
    );
};

/** Throws an `UnexpectedResultError` unless toPositional returned an object with the query as a string and the values as an array. */
export const expectPositionalQuery = (result) => {
  if (
    typeof result !== 'object' ||
    result === null ||
    typeof result.sql !== 'string' ||
    !Array.isArray(result.values)
  )
    throw new UnexpectedResultError(
      `toPositional returned ${describeReturned(result)}, where the judge reads only an object with the query as a string and the values as an array`
    );
};

/** Counts refusals by code, with every code of the package counted from zero. */
export const createRefusalTally = () =>
  Object.fromEntries(codes.map((code) => [code, 0]));

const codeOf = (error) =>
  typeof error === 'object' && error !== null ? error.code : undefined;

/** Says why an error is no refusal: it carries no code, a code the judge does not list, or a code of the package on an error that is not a `TypeError`. */
const describeNonRefusal = (error) => {
  const code = codeOf(error);

  if (code === undefined)
    return 'an error without a code, which is not a refusal: fix the package, or the judge if it made a call the package must not take';
  if (!codes.includes(code))
    return `an error with the code ${String(code)}, which the judge does not list among the codes of the package: if the package added the code, add it to the judge's list, and otherwise fix the package`;

  return `an error with the code ${code} that is not a TypeError, though the package throws every error with a code as a TypeError: fix the package`;
};

/** Returns the code of the package's refusal, or stops the judge with the batch, the template, the values, and the error, for an error that is no refusal. */
export const expectRefusal = (
  error,
  { title, template, values, caller = 'format' }
) => {
  const code = refusalCodeOf(error);

  if (code !== undefined) return code;

  const failure =
    error instanceof UnexpectedResultError
      ? `${error.message}: fix the package`
      : `${caller} threw ${describeNonRefusal(error)}`;

  throw new Error(
    `${title}: ${failure}\ntemplate: ${JSON.stringify(template)}\nvalues: ${JSON.stringify(values)}\nerror: ${describeError(error)}`,
    { cause: error }
  );
};

/**
 * Formats the template with each array of values in turn, and returns the first query written, with the values it took, or the code of the last refusal when every array is refused.
 *
 * The batches try values left over first: format runs stricter checks when values are left over.
 */
export const formatFirstWritten = (title, template, formatWithPlan, tried) => {
  let code;

  for (const values of tried) {
    try {
      return { sql: formatWithPlan(values), values, code: undefined };
    } catch (error) {
      code = expectRefusal(error, { title, template, values });
    }
  }

  return { sql: undefined, values: undefined, code };
};
