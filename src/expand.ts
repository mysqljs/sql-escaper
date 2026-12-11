import type { Expand, ExpandOptions, SqlValue } from './types.js';
import { invalidArgument } from './errors.js';
import { EXPAND_SYMBOL } from './expand-symbol.js';
import { readExpandOptions } from './options.js';
import {
  hasOwnProperty,
  imitations,
  isExpandable,
  isMark,
  isMarkable,
  isTemporal,
} from './value-kinds.js';

const pickColumns = (
  value: Expand['value'],
  columns: readonly string[]
): Map<string, SqlValue> => {
  const picked = new Map<string, SqlValue>();

  if (value instanceof Map) {
    try {
      for (const column of columns)
        if (value.has(column)) picked.set(column, value.get(column));
    } catch (error) {
      if (imitations.isRefusedAsMap(error, value))
        throw invalidArgument(
          new TypeError(imitations.passesFor('argument value', 'Map'))
        );

      throw error;
    }

    return picked;
  }

  for (const column of columns)
    if (hasOwnProperty.call(value, column)) picked.set(column, value[column]);

  return picked;
};

/** Marks an object or a `Map` to expand into `key = value` pairs wherever `format` or `escape` writes it, limited to the keys `columns` names. */
export const expand = (
  value: Record<string, unknown> | Map<string, SqlValue>,
  options: ExpandOptions
): Expand => {
  if (!isMarkable(value) || isTemporal(value))
    throw invalidArgument(
      new TypeError('argument value must be an object or a Map')
    );

  const columns = readExpandOptions(options);

  if (columns === undefined) return { [EXPAND_SYMBOL]: true, value };

  return { [EXPAND_SYMBOL]: true, value: pickColumns(value, columns) };
};

/** Tells whether `format` and `escape` write the value as a mark of `expand()`, including one made by another installed copy. */
export const isExpand = (value: unknown): value is Expand =>
  typeof value === 'object' &&
  value !== null &&
  isMark(value) &&
  isExpandable(value) &&
  !isTemporal(value);
