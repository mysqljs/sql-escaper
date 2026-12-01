import type { SqlMode } from './types.js';
import { hasOwnProperty } from './value-kinds.js';

export const sqlModeFlag = {
  ansiQuotes: 1,
  noBackslashEscapes: 2,
} as const;

/** Not SQL modes: what a scan does at an ambiguous quote instead of throwing. `reportAmbiguousQuote` returns the bitwise NOT of its position, `reportAmbiguousCommentEnd` returns the bitwise NOT of the opener of a MariaDB comment that holds one and ends right before `*` only when that quote is read in the given mode, and `readAmbiguousQuoteInMode`, which takes precedence, reads on as a server in the given mode does. */
export const scanFlag = {
  reportAmbiguousQuote: 4,
  readAmbiguousQuoteInMode: 8,
  reportAmbiguousCommentEnd: 16,
} as const;

export const sqlModeByFlags: readonly (Readonly<SqlMode> | undefined)[] = [
  undefined,
  Object.freeze({ ansiQuotes: true, noBackslashEscapes: false }),
  Object.freeze({ ansiQuotes: false, noBackslashEscapes: true }),
  Object.freeze({ ansiQuotes: true, noBackslashEscapes: true }),
];

const readNoBackslashEscapes = (sqlMode: SqlMode): boolean => {
  if (!hasOwnProperty.call(sqlMode, 'noBackslashEscapes')) return false;

  const noBackslashEscapes = sqlMode.noBackslashEscapes;

  if (noBackslashEscapes === undefined) return false;
  if (typeof noBackslashEscapes !== 'boolean')
    throw new TypeError(
      `sqlMode.noBackslashEscapes must be a boolean, received ${noBackslashEscapes === null ? 'null' : typeof noBackslashEscapes}`
    );

  return noBackslashEscapes;
};

export const toModeFlags = (sqlMode: SqlMode | undefined): number => {
  if (sqlMode === undefined || sqlMode === null) return 0;

  return (
    (sqlMode.ansiQuotes === true ? sqlModeFlag.ansiQuotes : 0) |
    (readNoBackslashEscapes(sqlMode) ? sqlModeFlag.noBackslashEscapes : 0)
  );
};
