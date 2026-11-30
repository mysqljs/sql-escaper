import type { Expand, Raw, SqlValue, TemporalValue } from './types.js';
import { EXPAND_SYMBOL } from './expand-symbol.js';

export const hasOwnProperty = Object.prototype.hasOwnProperty;

export const isRecord = (value: unknown): value is Record<string, SqlValue> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Set) &&
  !(value instanceof Map);

export const isDate = (value: unknown): value is Date =>
  Object.prototype.toString.call(value) === '[object Date]';

export const isTemporal = (value: unknown): value is TemporalValue =>
  Object.prototype.toString.call(value).startsWith('[object Temporal.');

export const hasSqlString = (value: unknown): value is Raw =>
  typeof value === 'object' &&
  value !== null &&
  'toSqlString' in value &&
  typeof value.toSqlString === 'function';

const isOwn = <Key extends PropertyKey>(
  value: object,
  key: Key
): value is Record<Key, unknown> => hasOwnProperty.call(value, key);

export const isExpandable = (value: object): value is Expand['value'] =>
  !(
    Array.isArray(value) ||
    value instanceof Uint8Array ||
    value instanceof Date ||
    hasSqlString(value) ||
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
