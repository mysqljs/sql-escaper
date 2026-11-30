import type { Raw } from './types.js';

export const raw = (sql: string): Raw => {
  if (typeof sql !== 'string')
    throw new TypeError('argument sql must be a string');

  return {
    toSqlString: () => sql,
  };
};
