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

/*
 * An error's stack starts where the error is created: each function below takes one created where the input was rejected.
 * Object.defineProperty keeps the code an own property, where assignment would call a setter, or stop at a read-only code, that a prototype defines.
 */
export const invalidArgument = (error: TypeError): TypeError =>
  Object.defineProperty(error, 'code', invalidArgumentCode);

export const invalidValue = (error: TypeError): TypeError =>
  Object.defineProperty(error, 'code', invalidValueCode);

export const ambiguousSql = (error: TypeError): TypeError =>
  Object.defineProperty(error, 'code', ambiguousSqlCode);
