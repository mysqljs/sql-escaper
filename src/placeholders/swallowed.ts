import { scanFlag } from '../mode-flags.js';
import { charCode } from '../scanning/characters.js';
import { findNextNamedOrPositional } from './named.js';

export const findNextSwallowed = (
  maskedSql: string,
  start: number,
  modeFlags: number
): number => {
  const position = findNextNamedOrPositional(
    maskedSql,
    start,
    modeFlags | scanFlag.reportAmbiguousQuote
  );

  return Math.max(position, -1);
};

export const findSwallowedPlaceholder = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  let position = findNextSwallowed(sql, start, modeFlags);

  if ((modeFlags & scanFlag.positionalReading) !== 0) return position;

  while (position !== -1) {
    let end = position + 1;

    while (sql.charCodeAt(end) === charCode.questionMark) end++;

    if (
      sql.charCodeAt(position) === charCode.questionMark &&
      end - position <= 2
    )
      return position;

    position = findNextSwallowed(sql, end, modeFlags);
  }

  return -1;
};
