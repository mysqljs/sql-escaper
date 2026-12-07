import type { ErrorCode } from './types.js';

// Inherits nothing: a get or a set on Object.prototype would turn a descriptor literal into an invalid one
const codeDescriptor = (code: ErrorCode): PropertyDescriptor =>
  Object.assign(Object.create(null), {
    value: code,
    enumerable: true,
    writable: true,
    configurable: true,
  });

const invalidArgumentCode = codeDescriptor('ERR_SQL_ESCAPER_INVALID_ARGUMENT');
const invalidValueCode = codeDescriptor('ERR_SQL_ESCAPER_INVALID_VALUE');
const ambiguousSqlCode = codeDescriptor('ERR_SQL_ESCAPER_AMBIGUOUS_SQL');

/** Names what an error received: `null` and `array` apart from `object`, and any other value by its type. */
export const typeOf = (value: unknown): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';

  return typeof value;
};

// Under a code that a prototype holds, an assignment may call its setter or stop at a read-only property, and defining costs more than assigning
const withCode = (
  error: TypeError & { code?: ErrorCode },
  code: ErrorCode,
  descriptor: PropertyDescriptor
): TypeError => {
  if ('code' in error) return Object.defineProperty(error, 'code', descriptor);

  error.code = code;

  return error;
};

// An error's stack starts where the error is created: each function below takes one created where the input was rejected
export const invalidArgument = (error: TypeError): TypeError =>
  withCode(error, 'ERR_SQL_ESCAPER_INVALID_ARGUMENT', invalidArgumentCode);

export const invalidValue = (error: TypeError): TypeError =>
  withCode(error, 'ERR_SQL_ESCAPER_INVALID_VALUE', invalidValueCode);

export const ambiguousSql = (error: TypeError): TypeError =>
  withCode(error, 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL', ambiguousSqlCode);
