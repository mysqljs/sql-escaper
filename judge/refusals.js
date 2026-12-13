// The `ErrorCode` type of the package lists them, and the build exports no value that holds them.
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

/** A count of refusals for each code, each from zero, so every code has a count to pin. */
export const createRefusalTally = () =>
  Object.fromEntries(codes.map((code) => [code, 0]));

/** Returns the code of the package's refusal, or stops the judge with the batch, the template, the values, and the error, for an error that is no refusal. */
const expectRefusal = (error, { title, template, values }) => {
  const code = refusalCodeOf(error);

  if (code !== undefined) return code;

  throw new Error(
    `${title}: format threw an error that carries no code of the package, so it is not a refusal: fix the package, or the judge if it made a call the package must not take\ntemplate: ${JSON.stringify(template)}\nvalues: ${JSON.stringify(values)}\nerror: ${describeError(error)}`,
    { cause: error }
  );
};

/** Formats the template with each array of values in turn, and returns the first query written, with the values it took, or the code of the last refusal when every array is refused. */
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
