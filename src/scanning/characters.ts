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
  lowercaseK: 107,
  lowercaseR: 114,
  lowercaseS: 115,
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
} as const;

MAY_OPEN_QUOTE_OR_COMMENT[charCode.singleQuote] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.doubleQuote] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.backtick] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.hash] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.dash] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.slash] = 1;

export const toLower = (code: number): number => code | 32;

export const isDigit = (code: number): boolean => code >= 48 && code <= 57;

export const isAsciiLetter = (code: number): boolean => {
  const lower = toLower(code);

  return lower >= 97 && lower <= 122;
};

export const isWordCharacter = (code: number): boolean =>
  isAsciiLetter(code) || isDigit(code) || code === 95;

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
