import type { Raw } from './types.js';
import { invalidArgument } from './errors.js';
import { RAW_SYMBOL } from './raw-symbol.js';

/** Marks SQL your code wrote to be written as it is, without escaping. */
export const raw = (sql: string): Raw => {
  if (typeof sql !== 'string')
    throw invalidArgument(new TypeError('argument sql must be a string'));

  return {
    [RAW_SYMBOL]: sql,
    toSqlString: () => sql,
  };
};
