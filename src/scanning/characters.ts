export const MAY_OPEN_QUOTE_OR_COMMENT = new Uint8Array(128);

export const charCode = {
  singleQuote: 39,
  doubleQuote: 34,
  backtick: 96,
  backslash: 92,
  hash: 35,
  dash: 45,
  slash: 47,
  asterisk: 42,
  exclamation: 33,
  plus: 43,
  uppercaseM: 77,
  lowercaseE: 101,
  lowercaseR: 114,
  lowercaseT: 116,
  questionMark: 63,
  colon: 58,
  comma: 44,
  equals: 61,
  dot: 46,
  at: 64,
  dollar: 36,
  openParenthesis: 40,
  closeParenthesis: 41,
  semicolon: 59,
  space: 32,
  lineFeed: 10,
  tab: 9,
  carriageReturn: 13,
  zero: 48,
  delete: 127,
} as const;

MAY_OPEN_QUOTE_OR_COMMENT[charCode.singleQuote] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.doubleQuote] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.backtick] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.hash] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.dash] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.slash] = 1;

// The placeholder searches also stop at a $, which may start dollar-quoted text: the other scans read past it as part of a name
export const MAY_OPEN_TEXT_OR_COMMENT = MAY_OPEN_QUOTE_OR_COMMENT.slice();

MAY_OPEN_TEXT_OR_COMMENT[charCode.dollar] = 1;

export const toLower = (code: number): number => code | 32;

export const isDigit = (code: number): boolean => code >= 48 && code <= 57;

export const isAsciiLetter = (code: number): boolean => {
  const lower = toLower(code);

  return lower >= 97 && lower <= 122;
};

export const isWordCharacter = (code: number): boolean =>
  isAsciiLetter(code) || isDigit(code) || code === 95;

// Filled by range: building them through the character tests as the module loads cost format 1.2% more CPU instructions on Node for objects in an ON DUPLICATE KEY UPDATE clause
const NAME_CHARACTERS = new Uint8Array(128)
  .fill(1, 48, 58)
  .fill(1, 65, 91)
  .fill(1, 97, 123);

NAME_CHARACTERS[95] = 1;

const JOINS_FOLLOWING_DOLLAR = new Uint8Array(128)
  .fill(1, 65, 91)
  .fill(1, 97, 123);

JOINS_FOLLOWING_DOLLAR[95] = 1;
JOINS_FOLLOWING_DOLLAR[charCode.dollar] = 1;
JOINS_FOLLOWING_DOLLAR[charCode.at] = 1;

/** The characters MySQL reads as part of a name in utf8mb4, `$` aside: ASCII letters, digits, `_`, and every character outside ASCII. */
const isNameCharacter = (code: number): boolean =>
  code < 128 ? NAME_CHARACTERS[code] === 1 : code >= 128;

/** Whether MySQL reads a `$` right after this character as part of a name or a variable, never as the start of dollar-quoted text. */
export const joinsFollowingDollar = (code: number): boolean =>
  code < 128 && JOINS_FOLLOWING_DOLLAR[code] === 1;

/** Where the name characters that start at `start` end. */
export const skipNameCharacters = (sql: string, start: number): number => {
  let end = start;

  while (isNameCharacter(sql.charCodeAt(end))) end++;

  return end;
};

/** The position of the first character before `end` that is not a name character, or -1. */
export const skipNameCharactersBefore = (sql: string, end: number): number => {
  let before = end - 1;

  while (isNameCharacter(sql.charCodeAt(before))) before--;

  return before;
};

/** The characters the MySQL and MariaDB lexers skip between tokens: space, tab, line feed, vertical tab, form feed, and carriage return. */
export const isWhitespace = (code: number): boolean =>
  code === charCode.space ||
  (code >= charCode.tab && code <= charCode.carriageReturn);

export const matchesWord = (
  sql: string,
  position: number,
  word: string,
  length: number
): boolean => {
  const wordLength = word.length;

  for (let offset = 0; offset < wordLength; offset++)
    if (toLower(sql.charCodeAt(position + offset)) !== word.charCodeAt(offset))
      return false;

  return (
    (position === 0 || !isWordCharacter(sql.charCodeAt(position - 1))) &&
    (position + wordLength >= length ||
      !isWordCharacter(sql.charCodeAt(position + wordLength)))
  );
};

export const skipDigits = (sql: string, start: number): number => {
  let end = start;

  while (isDigit(sql.charCodeAt(end))) end++;

  return end;
};
