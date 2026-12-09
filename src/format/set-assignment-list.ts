import type { AssignmentReader, SetListReader } from '../types.js';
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

const assignmentPart = {
  start: 0,
  column: 1,
  operator: 2,
  value: 3,
} as const;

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

    if (isWhitespace(code)) {
      position++;
      continue;
    }

    sawContent = true;
    lastWasComma = false;

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd !== -1) {
        position = contextEnd;
        continue;
      }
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

      continue;
    }

    if (code === charCode.openParenthesis) depth++;
    if (code === charCode.closeParenthesis && --depth < 0)
      return leaveSetList(list);

    if (depth === 0) {
      if (code === charCode.semicolon) return leaveSetList(list);

      lastWasComma = code === charCode.comma;
    }

    position++;
  }

  list.position = position;
  list.depth = depth;
  list.sawContent = sawContent;
  list.lastWasComma = lastWasComma;

  return depth === 0 && (!sawContent || lastWasComma);
};

export const createAssignmentReader = (setEnd: number): AssignmentReader => ({
  setEnd,
  position: setEnd,
  depth: 0,
  part: assignmentPart.start,
});

const leaveAssignments = (list: AssignmentReader): false => {
  list.position = LEFT_SET_LIST;

  return false;
};

const startsTerminator = (
  sql: string,
  position: number,
  length: number
): boolean => {
  const bucket =
    SET_CLAUSE_TERMINATORS_BY_FIRST[toLower(sql.charCodeAt(position))];

  if (bucket)
    for (const terminator of bucket)
      if (matchesWord(sql, position, terminator, length)) return true;

  return false;
};

/** The part of an assignment that a token at the top level of the list leaves the reading in: a comma starts the next assignment, and only the first `=` after a column is its operator. */
const partAfter = (part: number, code: number): number => {
  if (code === charCode.comma) return assignmentPart.start;
  if (part >= assignmentPart.operator) return assignmentPart.value;
  if (code !== charCode.equals) return assignmentPart.column;

  return part === assignmentPart.column
    ? assignmentPart.operator
    : assignmentPart.value;
};

/** Whether the first `=` at the top level of an assignment, after its column, is the last token before the placeholder. Resumes where the previous call on the same list stopped: each call must pass a later placeholder. */
export const followsAssignmentOperator = (
  sql: string,
  list: AssignmentReader,
  placeholderPosition: number,
  modeFlags: number
): boolean => {
  if (list.position === LEFT_SET_LIST) return false;

  const length = sql.length;
  let position = list.position;
  let depth = list.depth;
  let part = list.part;

  while (position < placeholderPosition) {
    const code = sql.charCodeAt(position);

    if (isWhitespace(code)) {
      position++;
      continue;
    }

    if (depth === 0) part = partAfter(part, code);

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd !== -1) {
        position = contextEnd;
        continue;
      }
    }

    if (isWordCharacter(code)) {
      if (depth === 0 && startsTerminator(sql, position, length))
        return leaveAssignments(list);

      do {
        position++;
      } while (
        position < placeholderPosition &&
        isWordCharacter(sql.charCodeAt(position))
      );

      continue;
    }

    if (code === charCode.openParenthesis) depth++;
    if (code === charCode.closeParenthesis && --depth < 0)
      return leaveAssignments(list);
    if (depth === 0 && code === charCode.semicolon)
      return leaveAssignments(list);

    position++;
  }

  list.position = position;
  list.depth = depth;
  list.part = part;

  return depth === 0 && part === assignmentPart.operator;
};

/** Whether only whitespace comes between `position` and the end of an assignment: the end of the query, a comma, a semicolon, or a word that ends the list. */
export const endsAssignmentAt = (sql: string, position: number): boolean => {
  const length = sql.length;
  let cursor = position;

  while (isWhitespace(sql.charCodeAt(cursor))) cursor++;

  if (cursor >= length) return true;

  const code = sql.charCodeAt(cursor);

  return (
    code === charCode.comma ||
    code === charCode.semicolon ||
    startsTerminator(sql, cursor, length)
  );
};

const isNameCharacter = (code: number): boolean =>
  isWordCharacter(code) || code === charCode.dollar || code >= 128;

// The servers read a SET joined to a name as part of it: after a dot, an @, a $, or a character past ASCII, or before a $, a character past ASCII, or a dot and a name character
const isPartOfName = (sql: string, position: number): boolean => {
  const before = sql.charCodeAt(position - 1);
  const after = sql.charCodeAt(position + 3);

  return (
    before === charCode.dot ||
    before === charCode.at ||
    before === charCode.dollar ||
    before >= 128 ||
    after === charCode.dollar ||
    after >= 128 ||
    (after === charCode.dot && isNameCharacter(sql.charCodeAt(position + 4)))
  );
};

const isCharsetWordEndingAt = (sql: string, end: number): boolean => {
  let start = end;

  while (isWordCharacter(sql.charCodeAt(start - 1))) start--;

  if (end - start === 4) return matchesWord(sql, start, 'char', end);

  return end - start === 9 && matchesWord(sql, start, 'character', end);
};

const charsetWordAhead = (
  sql: string,
  from: number,
  to: number,
  modeFlags: number
): boolean => {
  let isCharset = false;

  for (let position = from; position < to; position++) {
    const code = sql.charCodeAt(position);

    if (isWhitespace(code)) continue;
    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd > position) {
        if (
          code === charCode.singleQuote ||
          code === charCode.doubleQuote ||
          code === charCode.backtick
        )
          isCharset = false;

        position = contextEnd - 1;
        continue;
      }
    }

    if (!isWordCharacter(code)) {
      isCharset = false;
      continue;
    }

    while (isWordCharacter(sql.charCodeAt(position + 1))) position++;

    isCharset = isCharsetWordEndingAt(sql, position + 1);
  }

  return isCharset;
};

// A comment may sit between CHARACTER and SET only where the text before SET crosses a line or ends a block comment
const followsCharsetWord = (
  sql: string,
  from: number,
  position: number,
  modeFlags: number
): boolean => {
  let before = position - 1;
  let crossesLine = false;

  while (before >= from && isWhitespace(sql.charCodeAt(before))) {
    if (sql.charCodeAt(before) === charCode.lineFeed) crossesLine = true;

    before--;
  }

  if (before < from) return false;

  const code = sql.charCodeAt(before);

  if (crossesLine || code === charCode.slash)
    return charsetWordAhead(sql, from, position, modeFlags);

  return (
    toLower(code) === charCode.lowercaseR &&
    isCharsetWordEndingAt(sql, before + 1)
  );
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

    if (
      lower === 115 &&
      matchesWord(sql, position, 'set', length) &&
      !isPartOfName(sql, position) &&
      !followsCharsetWord(sql, startFrom, position, modeFlags)
    )
      return position + 3;

    if (lower === 107 && matchesWord(sql, position, 'key', length)) {
      let cursor = position + 3;

      while (cursor < length && isWhitespace(sql.charCodeAt(cursor))) cursor++;

      if (matchesWord(sql, cursor, 'update', length)) return cursor + 6;
    }
  }

  return -1;
};
