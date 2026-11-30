import type { SetListReader } from '../types.js';
import {
  charCode,
  isDigit,
  isWhitespace,
  isWordCharacter,
  matchesWord,
  MAY_OPEN_QUOTE_OR_COMMENT,
  toLower,
} from '../scanning/characters.js';
import { skipSqlContext } from '../scanning/sql-context.js';

const SET_CLAUSE_TERMINATORS_BY_FIRST: Record<number, string[]> = {};

const SET_CLAUSE_TERMINATORS = [
  'where',
  'order',
  'group',
  'having',
  'limit',
  'union',
  'returning',
  'into',
  'for',
  'lock',
  'offset',
  'window',
  'procedure',
  'on',
] as const;

const LEFT_SET_LIST = -1;

for (const word of SET_CLAUSE_TERMINATORS) {
  const first = word.charCodeAt(0);
  const bucket = SET_CLAUSE_TERMINATORS_BY_FIRST[first];

  if (bucket) bucket.push(word);
  else SET_CLAUSE_TERMINATORS_BY_FIRST[first] = [word];
}

export const createSetListReader = (setEnd: number): SetListReader => ({
  setEnd,
  position: setEnd,
  depth: 0,
  sawContent: false,
  lastWasComma: false,
});

const leaveSetList = (list: SetListReader): false => {
  list.position = LEFT_SET_LIST;

  return false;
};

/** Resumes where the previous call on the same list stopped: each call must pass a later placeholder. */
export const isInSetAssignmentList = (
  sql: string,
  list: SetListReader,
  placeholderPosition: number,
  modeFlags: number
): boolean => {
  if (list.position === LEFT_SET_LIST) return false;

  const length = sql.length;
  let position = list.position;
  let depth = list.depth;
  let sawContent = list.sawContent;
  let lastWasComma = list.lastWasComma;

  while (position < placeholderPosition) {
    const code = sql.charCodeAt(position);

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd !== -1) {
        position = contextEnd;
        sawContent = true;
        lastWasComma = false;

        continue;
      }
    }

    if (isWhitespace(code)) {
      position++;
      continue;
    }

    if (code === charCode.openParen) {
      depth++;
      sawContent = true;
      lastWasComma = false;
      position++;

      continue;
    }

    if (code === charCode.closeParen) {
      if (--depth < 0) return leaveSetList(list);

      sawContent = true;
      lastWasComma = false;
      position++;

      continue;
    }

    if (isWordCharacter(code)) {
      if (depth === 0 && !isDigit(code)) {
        const bucket = SET_CLAUSE_TERMINATORS_BY_FIRST[toLower(code)];

        if (bucket)
          for (const terminator of bucket)
            if (matchesWord(sql, position, terminator, length))
              return leaveSetList(list);
      }

      do {
        position++;
      } while (
        position < placeholderPosition &&
        isWordCharacter(sql.charCodeAt(position))
      );

      sawContent = true;
      lastWasComma = false;

      continue;
    }

    if (depth === 0) {
      if (code === charCode.semicolon) return leaveSetList(list);

      if (code === charCode.comma) {
        lastWasComma = true;
        sawContent = true;
        position++;

        continue;
      }
    }

    sawContent = true;
    lastWasComma = false;
    position++;
  }

  list.position = position;
  list.depth = depth;
  list.sawContent = sawContent;
  list.lastWasComma = lastWasComma;

  return depth === 0 && (!sawContent || lastWasComma);
};

export const findSetKeyword = (
  sql: string,
  startFrom: number,
  modeFlags: number
): number => {
  const length = sql.length;

  for (let position = startFrom; position < length; position++) {
    const code = sql.charCodeAt(position);

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd < -1) return contextEnd;
      if (contextEnd !== -1) {
        position = contextEnd - 1;
        continue;
      }
    }

    const lower = toLower(code);

    if (lower === 115 && matchesWord(sql, position, 'set', length))
      return position + 3;

    if (lower === 107 && matchesWord(sql, position, 'key', length)) {
      let cursor = position + 3;

      while (cursor < length && isWhitespace(sql.charCodeAt(cursor))) cursor++;

      if (matchesWord(sql, cursor, 'update', length)) return cursor + 6;
    }
  }

  return -1;
};
