import type {
  Expand,
  SqlStringObject,
  SqlValue,
  StringConversions,
  TemporalValue,
} from './types.js';
import { EXPAND_SYMBOL } from './expand-symbol.js';
import { RAW_SYMBOL } from './raw-symbol.js';

export const hasOwnProperty = Object.prototype.hasOwnProperty;

const valueOfReturningItself = Object.prototype.valueOf;

export const isRecord = (value: unknown): value is Record<string, SqlValue> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Set) &&
  !(value instanceof Map);

export const isList = (value: unknown): value is SqlValue[] | Set<SqlValue> =>
  Array.isArray(value) || value instanceof Set;

/** Tells whether a list cannot be the value of one column: it holds zero or several values, or only one that is itself such a list, at any depth. */
export const isListNotOneValue = (
  list: SqlValue[] | Set<SqlValue>
): boolean => {
  if ((Array.isArray(list) ? list.length : list.size) !== 1) return true;

  const only = Array.isArray(list) ? list[0] : list.values().next().value;

  return isList(only) && isListNotOneValue(only);
};

export const isDate = (value: unknown): value is Date =>
  Object.prototype.toString.call(value) === '[object Date]';

export const isTemporal = (value: unknown): value is TemporalValue =>
  Object.prototype.toString.call(value).startsWith('[object Temporal.');

export const hasSqlString = (value: object): value is SqlStringObject =>
  'toSqlString' in value && typeof value.toSqlString === 'function';

const isOwn = <Key extends PropertyKey>(
  value: object,
  key: Key
): value is Record<Key, unknown> => hasOwnProperty.call(value, key);

/** Returns the SQL of a value `raw()` created, in any installed copy, or `undefined` for any other value. */
export const rawSqlOf = (value: object): string | undefined => {
  if (!(RAW_SYMBOL in value && isOwn(value, RAW_SYMBOL))) return undefined;

  const sql = value[RAW_SYMBOL];

  return typeof sql === 'string' ? sql : undefined;
};

export const isExpandable = (value: object): value is Expand['value'] =>
  !(
    Array.isArray(value) ||
    value instanceof Uint8Array ||
    value instanceof Date ||
    rawSqlOf(value) !== undefined ||
    isDate(value)
  ) &&
  (isRecord(value) || value instanceof Map);

export const isMarkable = (value: unknown): value is Expand['value'] =>
  typeof value === 'object' &&
  value !== null &&
  isExpandable(value) &&
  !hasOwnProperty.call(value, EXPAND_SYMBOL);

export const isMark = (value: object): value is Expand =>
  isOwn(value, EXPAND_SYMBOL) &&
  value[EXPAND_SYMBOL] === true &&
  isOwn(value, 'value') &&
  isMarkable(value.value);

/** For an object `String` just failed on, tells whether the failure came from having no method to give text rather than from the object's own code. */
export const hasNoStringForm = (value: StringConversions): boolean => {
  try {
    if (
      typeof value[Symbol.toPrimitive] === 'function' ||
      typeof value.toString === 'function'
    )
      return false;

    const valueOf = value.valueOf;

    return typeof valueOf !== 'function' || valueOf === valueOfReturningItself;
  } catch {
    return false;
  }
};

export const isDefaultText = (value: object, text: string): boolean =>
  text ===
  (typeof value === 'function'
    ? Function.prototype.toString.call(value)
    : Object.prototype.toString.call(value));
