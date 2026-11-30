import { charCode, MAY_OPEN_QUOTE_OR_COMMENT } from '../scanning/characters.js';
import { skipSqlContext } from '../scanning/sql-context.js';

export const findNextPlaceholder = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  const sqlLength = sql.length;

  for (let position = start; position < sqlLength; position++) {
    const code = sql.charCodeAt(position);

    if (code === charCode.questionMark) return position;

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd !== -1) position = contextEnd - 1;
    }
  }

  return -1;
};

export const rejectAmbiguousStringsAfter = (
  sql: string,
  placeholderPosition: number,
  modeFlags: number
): void => {
  let position = placeholderPosition;

  while (position !== -1)
    position = findNextPlaceholder(sql, position + 1, modeFlags);
};
