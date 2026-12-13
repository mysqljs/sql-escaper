import { readFile } from 'node:fs/promises';

// The build exports no value that holds them, and the judge checks them against the package's `ErrorCode` type before it starts
export const errorCodes = {
  ambiguousSql: 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL',
  invalidArgument: 'ERR_SQL_ESCAPER_INVALID_ARGUMENT',
  invalidValue: 'ERR_SQL_ESCAPER_INVALID_VALUE',
};

const codes = Object.values(errorCodes);
const typesFile = new URL('../src/types.ts', import.meta.url);
const errorCodeType = /export type ErrorCode =([^;]+);/;
const quotedCode = /'([A-Z_]+)'/g;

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
const expectRefusal = (error, { title, template, values }) => {
  const code = refusalCodeOf(error);

  if (code !== undefined) return code;

  throw new Error(
    `${title}: format threw ${describeNonRefusal(error)}\ntemplate: ${JSON.stringify(template)}\nvalues: ${JSON.stringify(values)}\nerror: ${describeError(error)}`,
    { cause: error }
  );
};

/** Throws unless the codes the judge lists are the ones the `ErrorCode` type of the package declares. */
export const checkDeclaredCodes = async () => {
  const declaration = errorCodeType.exec(await readFile(typesFile, 'utf8'));

  if (declaration === null)
    throw new Error(
      'The package declares no ErrorCode type where the judge reads it: point the judge at the type that lists the codes of the package'
    );

  const declared = Array.from(
    declaration[1].matchAll(quotedCode),
    ([, code]) => code
  );
  const changes = [
    ...declared
      .filter((code) => !codes.includes(code))
      .map((code) => `add ${code}, which the package declares`),
    ...codes
      .filter((code) => !declared.includes(code))
      .map((code) => `remove ${code}, which the package no longer declares`),
  ];

  if (changes.length > 0)
    throw new Error(
      `The judge's list of error codes differs from the ErrorCode type of the package: ${changes.join(', and ')}`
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
