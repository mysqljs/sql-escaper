import { isExpand } from 'sql-escaper-v1';

export const typeOf = (value) => Object.prototype.toString.call(value);

export const isObject = (value) => typeof value === 'object' && value !== null;

export const isList = (value) => Array.isArray(value) || value instanceof Set;

export const isDateOrTemporal = (value) =>
  typeOf(value) === '[object Date]' ||
  typeOf(value).startsWith('[object Temporal.');

export const isListBufferOrDate = (value) =>
  isList(value) || value instanceof Uint8Array || isDateOrTemporal(value);

export const hasSqlStringMethod = (value) =>
  isObject(value) && typeof value.toSqlString === 'function';

/** An object or a `Map` not marked with `expand`, other than a list, a buffer, a date, and an object whose SQL the unsafe use `toSqlString` writes. */
export const isUnmarkedObject = (value) =>
  isObject(value) &&
  !isExpand(value) &&
  !isListBufferOrDate(value) &&
  !hasSqlStringMethod(value);
