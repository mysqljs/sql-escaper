import type { Expand, SqlValue } from './types.js';
import { EXPAND_SYMBOL } from './expand-symbol.js';
import {
  hasOwnProperty,
  isExpandable,
  isMark,
  isMarkable,
  isTemporal,
} from './value-kinds.js';

const isColumnList = (columns: unknown): columns is readonly string[] => {
  if (!Array.isArray(columns)) return false;

  const length = columns.length;

  for (let index = 0; index < length; index++)
    if (typeof columns[index] !== 'string') return false;

  return true;
};

const pickColumns = (
  value: Expand['value'],
  columns: readonly string[]
): Map<string, SqlValue> => {
  const picked = new Map<string, SqlValue>();

  if (value instanceof Map) {
    for (const column of columns)
      if (value.has(column)) picked.set(column, value.get(column));

    return picked;
  }

  for (const column of columns)
    if (hasOwnProperty.call(value, column)) picked.set(column, value[column]);

  return picked;
};

export const expand = (
  value: Record<string, unknown> | Map<string, SqlValue>,
  columns?: readonly string[]
): Expand => {
  if (!isMarkable(value) || isTemporal(value))
    throw new TypeError('argument value must be an object or a Map');

  if (columns === undefined) return { [EXPAND_SYMBOL]: true, value };

  if (!isColumnList(columns))
    throw new TypeError('argument columns must be an array of strings');

  return { [EXPAND_SYMBOL]: true, value: pickColumns(value, columns) };
};

/** Tells whether `format` and `escape` write the value as a mark of `expand()`, including one made by another installed copy. */
export const isExpand = (value: unknown): value is Expand =>
  typeof value === 'object' &&
  value !== null &&
  isMark(value) &&
  isExpandable(value) &&
  !isTemporal(value);
