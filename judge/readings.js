// The judge's own readings of where a template holds parameters: each server's, from the lexer of its source at the tag the judge runs, and the package's, as the README documents it
const code = {
  tab: 9,
  carriageReturn: 13,
  space: 32,
  exclamation: 33,
  doubleQuote: 34,
  hash: 35,
  dollar: 36,
  singleQuote: 39,
  asterisk: 42,
  plus: 43,
  dash: 45,
  dot: 46,
  slash: 47,
  zero: 48,
  one: 49,
  nine: 57,
  questionMark: 63,
  at: 64,
  uppercaseA: 65,
  uppercaseE: 69,
  uppercaseF: 70,
  uppercaseM: 77,
  uppercaseZ: 90,
  backslash: 92,
  underscore: 95,
  backtick: 96,
  lowercaseA: 97,
  lowercaseB: 98,
  lowercaseE: 101,
  lowercaseF: 102,
  lowercaseX: 120,
  lowercaseZ: 122,
  delete: 127,
  firstNonAscii: 128,
};
const shortVersionDigits = 5;
const longVersionDigits = 6;

const isDigit = (character) => character >= code.zero && character <= code.nine;

const isLetter = (character) =>
  (character >= code.uppercaseA && character <= code.uppercaseZ) ||
  (character >= code.lowercaseA && character <= code.lowercaseZ);

// ident_map, the characters both families read as part of a name: letters, digits, `_`, `$`, and every byte outside ASCII, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/mysys/sql_chars.c#L86-L124 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/strings/sql_chars.cc#L87-L122, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/mysys/charset.c#L79-L119 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/mysys/charset.c#L72-L112
const isIdentifierCharacter = (character) =>
  isDigit(character) ||
  isLetter(character) ||
  character === code.underscore ||
  character === code.dollar ||
  character >= code.firstNonAscii;

const isSpace = (character) =>
  character === code.space ||
  (character >= code.tab && character <= code.carriageReturn);

const opensComment = (sql, position) =>
  sql.charCodeAt(position) === code.slash &&
  sql.charCodeAt(position + 1) === code.asterisk;

const closesComment = (sql, position) =>
  sql.charCodeAt(position) === code.asterisk &&
  sql.charCodeAt(position + 1) === code.slash;

export const isInside = (position, { start, end }) =>
  position > start && position < end;

// get_text, which reads a string: a backslash escapes the next character unless NO_BACKSLASH_ESCAPES is set, and a doubled quote stands for one, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L997-L1034 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1039-L1069, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L1628-L1668 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L1639-L1679. A quoted name reads no backslash and a doubled delimiter stands for one: MY_LEX_USER_VARIABLE_DELIMITER, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1721-L1742 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1784-L1802, and scan_ident_delimited, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2927-L2978 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2995-L3046
const quotedEnd = (sql, start, readsBackslashEscapes) => {
  const quote = sql.charCodeAt(start);

  for (let position = start + 1; position < sql.length; position++) {
    const character = sql.charCodeAt(position);

    if (readsBackslashEscapes && character === code.backslash) position++;
    else if (character === quote && sql.charCodeAt(position + 1) === quote)
      position++;
    else if (character === quote) return position + 1;
  }

  return sql.length;
};

// MY_LEX_COMMENT, which reads `#` and `--` comments to the line break, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1888-L1893 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1933-L1938, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2390-L2395 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2401-L2406
const lineEnd = (sql, start) => {
  const lineBreak = sql.indexOf('\n', start);

  return lineBreak === -1 ? sql.length : lineBreak;
};

// `--` opens a comment before whitespace or a control character, the end of the query included, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1431-L1437 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1522-L1527, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2082-L2088 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2093-L2099
const serverOpensDashComment = (character) =>
  Number.isNaN(character) ||
  character <= code.space ||
  character === code.delete;

const packageOpensDashComment = (character) =>
  Number.isNaN(character) || character <= code.space;

/** Where the string, quoted name, or line comment that starts at the position ends, or -1 when none starts there. A `"` starts a quoted name under ANSI_QUOTES, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1862-L1872 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1908-L1917, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2366-L2375 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2377-L2386. */
const contextEnd = (sql, position, { sqlMode, opensDashComment }) => {
  const character = sql.charCodeAt(position);

  if (
    character === code.singleQuote ||
    (character === code.doubleQuote && !sqlMode.ansiQuotes)
  )
    return quotedEnd(sql, position, !sqlMode.noBackslashEscapes);
  if (character === code.backtick || character === code.doubleQuote)
    return quotedEnd(sql, position, false);
  if (character === code.hash) return lineEnd(sql, position + 1);
  if (
    character === code.dash &&
    sql.charCodeAt(position + 1) === code.dash &&
    opensDashComment(sql.charCodeAt(position + 2))
  )
    return lineEnd(sql, position + 2);

  return -1;
};

const opensString = (sql, position, { ansiQuotes }) => {
  const character = sql.charCodeAt(position);

  return (
    character === code.singleQuote ||
    (character === code.doubleQuote && !ansiQuotes)
  );
};

/** The first quote of the string from `start` to `end` that an odd number of backslashes precedes, where the string ends when a backslash escapes nothing and goes on when it escapes the quote, or Infinity. */
const ambiguousQuoteIn = (sql, start, end) => {
  const quote = sql.charCodeAt(start);
  let backslashes = 0;

  for (let position = start + 1; position < end; position++) {
    const character = sql.charCodeAt(position);

    if (character === quote && backslashes % 2 === 1) return position;

    backslashes = character === code.backslash ? backslashes + 1 : 0;
  }

  return Number.POSITIVE_INFINITY;
};

/** The first quote that the string the reader reads from `start` to `end`, if it is one, holds after an odd number of backslashes, or Infinity. */
const ambiguousQuoteOf = (sql, start, end, { sqlMode }) =>
  opensString(sql, start, sqlMode)
    ? ambiguousQuoteIn(sql, start, end)
    : Number.POSITIVE_INFINITY;

/** Adds the position of each `*\/` from after `start` to before `end` to `hiddenEnds`. */
const collectHiddenEnds = (sql, start, end, hiddenEnds) => {
  for (
    let found = sql.indexOf('*/', start + 1);
    found !== -1 && found + 1 < end;
    found = sql.indexOf('*/', found + 1)
  )
    hiddenEnds.push(found);
};

const isExponent = (character) =>
  character === code.lowercaseE || character === code.uppercaseE;

const isSign = (character) =>
  character === code.plus || character === code.dash;

const isHexDigit = (character) =>
  isDigit(character) ||
  (character >= code.uppercaseA && character <= code.uppercaseF) ||
  (character >= code.lowercaseA && character <= code.lowercaseF);

const isBinaryDigit = (character) =>
  character === code.zero || character === code.one;

const isHostnameCharacter = (character) =>
  isDigit(character) ||
  isLetter(character) ||
  character === code.dot ||
  character === code.underscore ||
  character === code.dollar;

/** Whether the character at the position may belong to a name, a number, a separator `.`, or a variable: an exponent's sign counts after `e` or `E`. */
const isWordCharacter = (sql, position) => {
  const character = sql.charCodeAt(position);

  return (
    isIdentifierCharacter(character) ||
    character === code.dot ||
    character === code.at ||
    (isSign(character) && isExponent(sql.charCodeAt(position - 1)))
  );
};

const endOfRun = (sql, start, belongs) => {
  let end = start;

  while (belongs(sql.charCodeAt(end))) end++;

  return end;
};

const isBackslash = (character) => character === code.backslash;

/** Whether the `?` at the position is a parameter where a server reads SQL: no name character follows it. */
export const isParameterAt = (sql, position) =>
  !isIdentifierCharacter(sql.charCodeAt(position + 1));

/** The first `'` or `"` that an odd number of backslashes precedes anywhere in the template, or Infinity. */
export const firstQuoteAfterOddBackslashes = (sql) => {
  let runStart = sql.indexOf('\\');

  while (runStart !== -1) {
    const runEnd = endOfRun(sql, runStart, isBackslash);
    const after = sql.charCodeAt(runEnd);

    if (
      (runEnd - runStart) % 2 === 1 &&
      (after === code.singleQuote || after === code.doubleQuote)
    )
      return runEnd;

    runStart = sql.indexOf('\\', runEnd + 1);
  }

  return Number.POSITIVE_INFINITY;
};

const identifierEnd = (sql, start) =>
  endOfRun(sql, start, isIdentifierCharacter);

// After a name, a `.` that a name character follows is a separator, and the name after it is read with no keyword and no dollar-quoted text
const separatedNamesEnd = (sql, nameEnd) => {
  let end = nameEnd;

  while (
    sql.charCodeAt(end) === code.dot &&
    isIdentifierCharacter(sql.charCodeAt(end + 1))
  )
    end = identifierEnd(sql, end + 1);

  return end;
};

// MY_LEX_REAL: digits, then an exponent with an optional sign and digits, where MY_LEX_CHAR reads a character other than a digit after the exponent as a token of its own
const realEnd = (sql, fractionStart) => {
  const fractionEnd = endOfRun(sql, fractionStart, isDigit);

  if (!isExponent(sql.charCodeAt(fractionEnd))) return fractionEnd;

  const exponentStart = isSign(sql.charCodeAt(fractionEnd + 1))
    ? fractionEnd + 2
    : fractionEnd + 1;

  return isDigit(sql.charCodeAt(exponentStart))
    ? endOfRun(sql, exponentStart, isDigit)
    : exponentStart + 1;
};

// MY_LEX_NUMBER_IDENT: a hex or binary number or an integer, unless a name character follows, which makes the whole a name. Whatever follows, a number with an exponent ends with the digits of its exponent, and a decimal where MY_LEX_REAL ends it
const numberEnd = (sql, start) => {
  const radix = sql.charCodeAt(start + 1);

  if (
    sql.charCodeAt(start) === code.zero &&
    (radix === code.lowercaseX || radix === code.lowercaseB)
  ) {
    const digitsEnd = endOfRun(
      sql,
      start + 2,
      radix === code.lowercaseX ? isHexDigit : isBinaryDigit
    );

    return digitsEnd > start + 2 &&
      !isIdentifierCharacter(sql.charCodeAt(digitsEnd))
      ? digitsEnd
      : separatedNamesEnd(sql, identifierEnd(sql, digitsEnd));
  }

  const digitsEnd = endOfRun(sql, start, isDigit);
  const after = sql.charCodeAt(digitsEnd);

  if (after === code.dot) return realEnd(sql, digitsEnd + 1);
  if (!isIdentifierCharacter(after)) return digitsEnd;
  if (isExponent(after)) {
    const exponentStart = isSign(sql.charCodeAt(digitsEnd + 1))
      ? digitsEnd + 2
      : digitsEnd + 1;

    if (isDigit(sql.charCodeAt(exponentStart)))
      return endOfRun(sql, exponentStart, isDigit);
  }

  return separatedNamesEnd(sql, identifierEnd(sql, digitsEnd + 1));
};

// MY_LEX_USER_END, MY_LEX_HOSTNAME, MY_LEX_SYSTEM_VAR, and MY_LEX_IDENT_OR_KEYWORD: `@` before a quote or a backtick stands alone, `@@` reads a system variable, with a separator `.` after it, and a lone `@` the letters, digits, `.`, `_`, and `$` after it
const variableEnd = (sql, at) => {
  const next = sql.charCodeAt(at + 1);

  if (
    next === code.singleQuote ||
    next === code.doubleQuote ||
    next === code.backtick
  )
    return at + 1;
  if (next !== code.at) return endOfRun(sql, at + 1, isHostnameCharacter);
  if (sql.charCodeAt(at + 2) === code.backtick) return at + 2;

  const nameEnd = identifierEnd(sql, at + 2);

  if (sql.charCodeAt(nameEnd) !== code.dot) return nameEnd;

  return isIdentifierCharacter(sql.charCodeAt(nameEnd + 1))
    ? separatedNamesEnd(sql, nameEnd)
    : nameEnd + 1;
};

// Where the token that starts at the position ends and the next one starts, with each name that a separator `.` joins to it
const tokenEnd = (sql, start) => {
  const character = sql.charCodeAt(start);

  if (isDigit(character)) return numberEnd(sql, start);
  if (character === code.dot && isDigit(sql.charCodeAt(start + 1)))
    return realEnd(sql, start + 1);
  if (
    character === code.dot &&
    isIdentifierCharacter(sql.charCodeAt(start + 1))
  )
    return separatedNamesEnd(sql, start);
  if (character === code.at) return variableEnd(sql, start);
  if (isIdentifierCharacter(character))
    return separatedNamesEnd(sql, identifierEnd(sql, start));

  return start + 1;
};

/**
 * Whether the lexer of MySQL 8.4 and 9.7 starts a token at the `$`, read from the start of the names, numbers, separators, and variables right before it, which `lastContextEnd`, the end of the string, quoted name, comment, or dollar-quoted text before them, bounds.
 *
 * MY_LEX_NUMBER_IDENT and MY_LEX_IDENT_START, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1676-L1763 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1695-L1782: digits that a name character follows, `$` included, make a name, `0x` and `0b` numbers included, except a number with an exponent, `1e5` or `1e+5`, which ends with the digits of its exponent. MY_LEX_INT_OR_REAL and MY_LEX_REAL, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1805-L1828 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1824-L1847: digits that a `.` follows are a decimal, with the digits and the exponent after the `.`, and MY_LEX_REAL_OR_POINT, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2092-L2099 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L2111-L2118, reads a `.` that starts a token as a decimal when a digit follows it, so a `$` after a number starts a token. A decimal's exponent with no digit after it, as in `1.e$`, leaves the character there to MY_LEX_CHAR, which reads it as a token of its own, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1502-L1532 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1520-L1550. Otherwise the `.` is a separator, MY_LEX_IDENT_SEP, which has the lexer read a name character after it as the start of a name, never of dollar-quoted text, as it does after a name, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1611-L1612, https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1660-L1674, and https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1753-L1754, 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1629-L1630, https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1679-L1693, and https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1772-L1773. A variable after `@` reads the `$` after it, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2100-L2158 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L2119-L2177. get_token gives back the character that ends each token, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L976-L978 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L990-L992.
 */
const startsToken = (sql, dollar, lastContextEnd) => {
  let position = dollar;

  while (position > lastContextEnd && isWordCharacter(sql, position - 1))
    position--;

  while (position < dollar) position = tokenEnd(sql, position);

  return position === dollar;
};

const tagEndOf = (sql, dollar) => {
  let tagEnd = dollar + 1;

  while (
    isIdentifierCharacter(sql.charCodeAt(tagEnd)) &&
    sql.charCodeAt(tagEnd) !== code.dollar
  )
    tagEnd++;

  return sql.charCodeAt(tagEnd) === code.dollar ? tagEnd : -1;
};

// get_dollar_quoted_text: the text ends at its closing tag, and the character that breaks a partial match of that tag is text, even a `$`, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1146-L1193 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1160-L1207
const closingTagEnd = (sql, opener, tagEnd) => {
  const delimiter = sql.slice(opener, tagEnd + 1);

  for (let position = tagEnd + 1; position < sql.length; position++) {
    if (sql.charCodeAt(position) !== code.dollar) continue;

    let matched = 1;

    while (
      matched < delimiter.length &&
      sql[position + matched] === delimiter[matched]
    )
      matched++;

    if (matched === delimiter.length) return position + matched;

    position += matched;
  }

  return -1;
};

// MY_LEX_IDENT_OR_DOLLAR_QUOTED_TEXT: a `$` that starts a token opens text when a tag of name characters and a `$` follow it, and reads as a name otherwise, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2160-L2191 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L2179-L2210, where 8.0.46 reads it as a name, https://github.com/mysql/mysql-server/blob/mysql-8.0.46/sql/sql_lex.cc#L1485-L1489
const serverDollarQuotedTextEnd = (sql, dollar, lastContextEnd) => {
  if (!startsToken(sql, dollar, lastContextEnd)) return -1;

  const tagEnd = tagEndOf(sql, dollar);

  if (tagEnd === -1) return -1;

  const end = closingTagEnd(sql, dollar, tagEnd);

  return end === -1 ? sql.length : end;
};

const holdsContextDelimiter = (sql, start, end) => {
  for (let position = start; position < end; position++) {
    const character = sql.charCodeAt(position);

    if (
      character === code.singleQuote ||
      character === code.doubleQuote ||
      character === code.backtick ||
      character === code.hash ||
      (character === code.dash &&
        sql.charCodeAt(position + 1) === code.dash &&
        packageOpensDashComment(sql.charCodeAt(position + 2))) ||
      opensComment(sql, position) ||
      closesComment(sql, position)
    )
      return true;
  }

  return false;
};

// README, Dollar-quoted text: a `$tag$` right after a digit, a dot, or a character outside ASCII, or with a character outside ASCII in its tag, may start text on one server and not on another, and toPositional throws for a placeholder past it
const divergentDollarSign = Symbol('divergent dollar sign');

const holdsNonAscii = (sql, start, end) => {
  for (let position = start; position < end; position++)
    if (sql.charCodeAt(position) >= code.firstNonAscii) return true;

  return false;
};

/**
 * What the README says the package reads at the `$`. Null when the `$` starts no text: right after a letter, `_`, `@`, or another `$` that ends no text, or with no tag and `$` after it. `divergentDollarSign` when servers may disagree on whether it starts text. Otherwise the text it starts, with where the text ends, the end of the query when it never closes, and whether servers read the rest of the query differently after it, for text that holds a quote, a backtick, `#`, `--` followed by whitespace, `/*`, or `*\/`.
 */
const packageDollarQuotedText = (sql, dollar, lastTextEnd) => {
  const before = sql.charCodeAt(dollar - 1);
  const followsText = dollar === lastTextEnd;

  if (
    !followsText &&
    (isLetter(before) ||
      before === code.underscore ||
      before === code.at ||
      before === code.dollar)
  )
    return null;

  const tagEnd = tagEndOf(sql, dollar);

  if (tagEnd === -1) return null;
  if (
    holdsNonAscii(sql, dollar + 1, tagEnd) ||
    (!followsText &&
      (isDigit(before) || before === code.dot || before >= code.firstNonAscii))
  )
    return divergentDollarSign;

  const closedAt = closingTagEnd(sql, dollar, tagEnd);

  return {
    end: closedAt === -1 ? sql.length : closedAt,
    divergesAfter:
      closedAt !== -1 &&
      holdsContextDelimiter(sql, tagEnd + 1, closedAt - (tagEnd - dollar) - 1),
  };
};

const markerLength = (sql, start) => {
  const marker = sql.charCodeAt(start + 2);

  if (marker === code.exclamation || marker === code.plus) return 1;
  if (
    marker === code.uppercaseM &&
    sql.charCodeAt(start + 3) === code.exclamation
  )
    return 2;

  return 0;
};

/** The executable comment or optimizer hint that opens at the position, with its marker, where the marker ends, and where the digits after it, past a second `!`, start and end, or null. */
const openerAt = (sql, start) => {
  if (!opensComment(sql, start)) return null;

  const length = markerLength(sql, start);

  if (length === 0) return null;

  const marker = sql.slice(start + 2, start + 2 + length);
  const markerEnd = start + 2 + length;

  if (marker === '+')
    return {
      start,
      marker,
      markerEnd,
      digitsStart: markerEnd,
      digitsEnd: markerEnd,
    };

  const digitsStart =
    sql.charCodeAt(markerEnd) === code.exclamation ? markerEnd + 1 : markerEnd;
  let digitsEnd = digitsStart;

  while (isDigit(sql.charCodeAt(digitsEnd))) digitsEnd++;

  return { start, marker, markerEnd, digitsStart, digitsEnd };
};

// consume_comment, which reads a comment byte by byte with no notion of quotes or line comments: it ends at the first `*/`, and when it may nest, a `/*` opens one comment that ends at its own first `*/`, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1246-L1287 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1333-L1369, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L1813-L1854 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L1824-L1865
const plainCommentEnd = (sql, bodyStart) => {
  const end = sql.indexOf('*/', bodyStart);

  return end === -1 ? sql.length : end + 2;
};

const nestingCommentEnd = (sql, bodyStart, commentEnds, nestedOpeners) => {
  for (let position = bodyStart; position < sql.length; position++) {
    if (opensComment(sql, position)) {
      nestedOpeners.push(position);
      position = plainCommentEnd(sql, position + 2) - 1;

      if (closesComment(sql, position - 1)) commentEnds.push(position - 1);
    } else if (closesComment(sql, position)) return position + 2;
  }

  return sql.length;
};

/**
 * How a server of the family and version reads executable comments and hints, dollar-quoted text, and `--`.
 *
 * MY_LEX_LONG_COMMENT: a `/*!` comment, and on MariaDB a `/*M!` comment, runs when no version follows its marker, and otherwise when its version is at most the server's, which MariaDB never grants a `/*!` comment from 50700 to 99999, unless `skipsMySqlOnlyVersions` is false; a comment that does not run nests one level of comments, and every other `/*`, a hint and MySQL's `/*M!` included, opens a plain comment. MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1894-L1996 and 8.0.46 https://github.com/mysql/mysql-server/blob/mysql-8.0.46/sql/sql_lex.cc#L1865-L1966 read five digits; 8.1.0 https://github.com/mysql/mysql-server/blob/mysql-8.1.0/sql/sql_lex.cc#L1917-L1919, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1964-L1967, and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1983-L1986 read a sixth digit followed by whitespace in the character set of the connection, thd->charset(), 8.1.0 https://github.com/mysql/mysql-server/blob/mysql-8.1.0/sql/sql_lex.cc#L1431, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1478, and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1496. The judge connects in utf8mb4, the default of mysql2, whose table marks no byte outside ASCII as whitespace, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/strings/ctype-utf8.cc#L7098-L7115 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/strings/ctype-utf8.cc#L7089-L7106, so these servers read five digits before a character outside ASCII, which counts as whitespace with `readsNonAsciiAsSpace`, as in a character set that reads it so. MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2437-L2454 to 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2453-L2470 read any sixth digit, and 13.0.2 also runs a comment whose marker a second `!` follows only while its own version is lower than the comment's, https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2434-L2481. Elsewhere that `!` is no digit, so the comment runs. With `runsGaleraCheck`, MariaDB runs `/*!99997`, as a build with Galera does, cited on isVersionSkippedByEveryMariaDb.
 */
export const serverReading = (
  family,
  version,
  {
    skipsMySqlOnlyVersions = family === 'MariaDB',
    runsGaleraCheck = false,
    readsNonAsciiAsSpace = false,
  } = {}
) => {
  const isMariaDb = family === 'MariaDB';
  const readsLongVersions = isMariaDb || version >= 80_100;
  const readsReversed = isMariaDb && version >= 130_000;
  const isSpaceAt = (sql, position) => {
    const character = sql.charCodeAt(position);

    return (
      isSpace(character) ||
      (readsNonAsciiAsSpace && character >= code.firstNonAscii)
    );
  };

  const versionOf = (sql, start) => {
    let end = start;

    while (end - start < longVersionDigits && isDigit(sql.charCodeAt(end)))
      end++;

    if (end - start < shortVersionDigits) return null;
    if (
      end - start === longVersionDigits &&
      !(readsLongVersions && (isMariaDb || isSpaceAt(sql, end)))
    )
      end--;

    return { number: Number(sql.slice(start, end)), end };
  };

  const runsVersion = (marker, number) =>
    number <= version &&
    (!skipsMySqlOnlyVersions ||
      marker === 'M!' ||
      number < 50_700 ||
      number > 99_999 ||
      (runsGaleraCheck && number === 99_997));

  /** How the server reads the comment that opens at the position: `running`, as SQL from `bodyStart`, `skipped`, with one level of comments nested from `bodyStart`, or `plain`, with the executable comment or hint that opens there, if any. */
  const commentAt = (sql, start) => {
    const opener = openerAt(sql, start);

    if (
      opener === null ||
      opener.marker === '+' ||
      (opener.marker === 'M!' && !isMariaDb)
    )
      return { kind: 'plain', opener };

    const isReversed = readsReversed && opener.digitsStart > opener.markerEnd;
    const versionStart = isReversed ? opener.digitsStart : opener.markerEnd;
    const found = versionOf(sql, versionStart);

    if (found === null)
      return { kind: 'running', bodyStart: versionStart, opener };

    const runs = isReversed
      ? version < found.number
      : runsVersion(opener.marker, found.number);

    return runs
      ? { kind: 'running', bodyStart: found.end, opener }
      : {
          kind: 'skipped',
          bodyStart: versionStart,
          opener,
          version: isReversed ? null : found.number,
        };
  };

  return {
    family,
    version,
    commentAt,
    readsDollarQuotedText: !isMariaDb && version >= 80_100,
  };
};

/**
 * Reads a template as the server does. Returns the positions of the `?` it reads as parameters, the spans of the executable comments and hints it skips, with the marker of each, the version of each that is not reversed, and whether each opens inside a comment that it runs, and whether each of them ends, since a comment that does not is a syntax error, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1991-L1993, 8.0.46 https://github.com/mysql/mysql-server/blob/mysql-8.0.46/sql/sql_lex.cc#L1962-L1963, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2028-L2029, and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L2047-L2048, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2519-L2521 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2587-L2589, the spans of every comment it skips, where it reads the opener of an executable comment or hint, where it ends a comment, which of those comments do not nest and open in SQL, which ends it reads SQL after, where it opens a comment nested in a skipped one, and the `*\/` it reads inside a string, quoted name, line comment, or dollar-quoted text, and the first quote that a string it reads holds after an odd number of backslashes.
 *
 * A `?` outside strings, names, and comments is a parameter, PARAM_MARKER, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1475-L1476 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1547-L1548, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2093-L2102 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2104-L2113, unless a name character follows it, where the server rejects the query. A comment that runs is read as SQL and ends at the first `*\/` read as SQL, MY_LEX_END_LONG_COMMENT, which keeps one flag for it, so a comment that runs inside another adds no level, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex.cc#L1997-L2027 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L2052-L2080, MariaDB 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2525-L2540 to 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2593-L2608. A hint ends at its first `*\/` too: Hint_scanner::scan, MySQL 5.7.44 https://github.com/mysql/mysql-server/blob/mysql-5.7.44/sql/sql_lex_hints.h#L127-L134 to 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex_hints.cc#L95-L101, and consume_comment(0) before MariaDB tells a hint apart, 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2553-L2570.
 */
export const readAsServer = (sql, sqlMode, reading) => {
  const reader = { sqlMode, opensDashComment: serverOpensDashComment };
  const positions = [];
  const skipped = [];
  const comments = [];
  const openers = [];
  const commentEnds = [];
  const sqlCommentEnds = [];
  const endsBeforeSql = [];
  const nestedOpeners = [];
  const hiddenEnds = [];
  let isRunning = false;
  let lastContextEnd = 0;
  let ambiguousQuote = Number.POSITIVE_INFINITY;

  for (let position = 0; position < sql.length; position++) {
    if (sql.charCodeAt(position) === code.questionMark) {
      positions.push(position);
      continue;
    }

    if (isRunning && closesComment(sql, position)) {
      isRunning = false;
      commentEnds.push(position);
      endsBeforeSql.push(position);
      position++;
      lastContextEnd = position + 1;
      continue;
    }

    if (opensComment(sql, position)) {
      const comment = reading.commentAt(sql, position);

      if (comment.opener !== null) openers.push(position);
      if (comment.kind === 'running') {
        isRunning = true;
        position = comment.bodyStart - 1;
        lastContextEnd = comment.bodyStart;
        continue;
      }

      const nestedEnds = commentEnds.length;
      const end =
        comment.kind === 'skipped'
          ? nestingCommentEnd(
              sql,
              comment.bodyStart,
              commentEnds,
              nestedOpeners
            )
          : plainCommentEnd(sql, position + 2);
      const isClosed =
        end - 2 > position + 1 &&
        closesComment(sql, end - 2) &&
        commentEnds.lastIndexOf(end - 2) < nestedEnds;

      comments.push({ start: position, end });

      if (comment.opener !== null)
        skipped.push({
          start: position,
          end,
          isClosed,
          marker: comment.opener.marker,
          version: comment.version ?? null,
          isInRunningComment: isRunning,
        });
      if (isClosed) {
        commentEnds.push(end - 2);
        endsBeforeSql.push(end - 2);

        if (comment.kind === 'plain') sqlCommentEnds.push(end - 2);
      }

      position = end - 1;
      lastContextEnd = end;
      continue;
    }

    const end =
      reading.readsDollarQuotedText && sql.charCodeAt(position) === code.dollar
        ? serverDollarQuotedTextEnd(sql, position, lastContextEnd)
        : contextEnd(sql, position, reader);

    if (end === -1) continue;

    collectHiddenEnds(sql, position, end, hiddenEnds);
    ambiguousQuote = Math.min(
      ambiguousQuote,
      ambiguousQuoteOf(sql, position, end, reader)
    );
    position = end - 1;
    lastContextEnd = end;
  }

  return {
    positions,
    skipped,
    comments,
    openers,
    commentEnds,
    sqlCommentEnds,
    endsBeforeSql,
    nestedOpeners,
    hiddenEnds,
    ambiguousQuote,
  };
};

// MY_LEX_LONG_COMMENT: MariaDB skips a `/*!` comment whose version runs from 50700 to 99999, unless a build with Galera runs `/*!99997` as a consistency check, 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2446-L2452 and https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2463-L2473, 11.8.10 https://github.com/MariaDB/server/blob/mariadb-11.8.10/sql/sql_lex.cc#L2457-L2463 and https://github.com/MariaDB/server/blob/mariadb-11.8.10/sql/sql_lex.cc#L2474-L2484, 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2462-L2468 and https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2479-L2489, 13.0.2, where the range leaves out reversed comments, https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2466-L2480 and https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2509-L2519
const isVersionSkippedByEveryMariaDb = ({ marker, version }) =>
  marker === '!' &&
  version !== null &&
  version >= 50_700 &&
  version <= 99_999 &&
  version !== 99_997;

// The latest MariaDB, which runs every versioned comment but those that every MariaDB skips
const latestMariaDb = serverReading('MariaDB', 999_999);

/** Where every MariaDB ends the hint or the `/*!` comment that opens at the position, when no MariaDB runs it, or -1. MariaDB reads a hint as any comment that is not executable, with consume_comment(0), which runs no comment inside it and ends at its first `*\/`, 10.6.28 https://github.com/MariaDB/server/blob/mariadb-10.6.28/sql/sql_lex.cc#L2495-L2502, 11.8.10 https://github.com/MariaDB/server/blob/mariadb-11.8.10/sql/sql_lex.cc#L2506-L2513, and from 12.0 returns that comment as a hint, 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2511-L2529 and 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2552-L2570. */
const endSkippedByEveryMariaDb = (sql, start) => {
  const comment = latestMariaDb.commentAt(sql, start);

  if (comment.kind === 'plain' && comment.opener?.marker === '+')
    return plainCommentEnd(sql, start + 2);
  if (
    comment.kind === 'skipped' &&
    isVersionSkippedByEveryMariaDb({
      marker: comment.opener.marker,
      version: comment.version,
    })
  )
    return nestingCommentEnd(sql, comment.bodyStart, [], []);

  return -1;
};

/** The `/*M!` comment that every server ends at a `*\/` right before `*` that no comment opens before and no string, quoted name, or line comment hides, with where it ends, the positions of the `?` that a MariaDB that runs it reads, and the first quote that a string in it holds after an odd number of backslashes, or null. */
const plainMariaDbComment = (sql, opener, reader) => {
  const isVersioned =
    opener.digitsEnd - opener.digitsStart >= shortVersionDigits;
  const placeholders = [];
  let ambiguousQuote = Number.POSITIVE_INFINITY;

  for (let position = opener.digitsEnd; position < sql.length; position++) {
    if (closesComment(sql, position))
      return sql.charCodeAt(position + 2) === code.asterisk
        ? {
            start: opener.start,
            end: position + 2,
            placeholders,
            ambiguousQuote,
          }
        : null;
    if (opensComment(sql, position)) return null;
    if (sql.charCodeAt(position) === code.questionMark) {
      placeholders.push(position);
      continue;
    }

    const end = contextEnd(sql, position, reader);

    if (end === -1) continue;

    const inside = sql.slice(position, end);

    if (inside.includes('*/') || (isVersioned && inside.includes('/*')))
      return null;

    ambiguousQuote = Math.min(
      ambiguousQuote,
      ambiguousQuoteOf(sql, position, end, reader)
    );
    position = end - 1;
  }

  return null;
};

/** Whether the package, which reads a hint as SQL, reads the `*\/` that ends the hint inside a `#` or `--` comment that opens in that hint. */
export const endsInLineComment = (sql, { start, end }, sqlMode) => {
  const reader = { sqlMode, opensDashComment: packageOpensDashComment };
  const hintEnd = end - 2;

  for (let position = start + 3; position < hintEnd; position++) {
    const closedAt = opensComment(sql, position)
      ? plainCommentEnd(sql, position + 2)
      : contextEnd(sql, position, reader);

    if (closedAt === -1) continue;
    if (closedAt > hintEnd) {
      const character = sql.charCodeAt(position);

      return character === code.hash || character === code.dash;
    }

    position = closedAt - 1;
  }

  return false;
};

/** Whether the `/*` at the position is the slash of a `*\/*` at which one of the readings ends a comment. */
const followsCommentEnd = (sql, position, readings) =>
  sql.charCodeAt(position - 1) === code.asterisk &&
  readings.some(({ commentEnds }) => commentEnds.includes(position - 1));

/** Whether the `/*` at the position starts a `/*\/` at which one of the readings ends a comment that does not nest, and reads SQL after it. */
const precedesCommentEnd = (sql, position, readings) =>
  sql.charCodeAt(position + 2) === code.slash &&
  readings.some(({ sqlCommentEnds }) => sqlCommentEnds.includes(position + 1));

/**
 * Reads a template as the README says the package does: every executable comment and hint as SQL, so that a `*\/` ends none of them, except a `/*M!` comment that every server ends right before `*`, which it reads as MySQL's plain comment.
 *
 * With `readsDollarQuotedText`, it reads dollar-quoted text as toPositional does, and nothing from a `$` at which servers may disagree on whether text starts, or from text after which they read the rest of the query differently. With `overlaps`, the readings of the servers, each with the ends of the comments it reads, it walks the template as toPositional does before it reads: it collects the slash of each `*\/*` and `/*\/` at which a reading ends a comment, past a string, quoted name, or line comment that holds `*\/` too, and reads SQL past a `*\/*`. With `template`, the query that `sql` reads with characters blanked, it ends each hint and `/*!` comment that no MariaDB runs where that query ends it, and with `exemptsAt`, it keeps only those for whose opening position it returns true. Returns the positions of the parameters, the plain `/*M!` comments with the `?` that a MariaDB that runs one reads in it, the spans of the hints and `/*!` comments that no MariaDB runs, each that opens outside the one before, the spans of the dollar-quoted text, the `*\/` it reads inside a string, quoted name, line comment, or dollar-quoted text, the overlapping slashes, the first quote that a string it reads holds after an odd number of backslashes, outside those `/*M!` comments and inside them, and the `$` where it stops reading, or Infinity, with where the text that starts there ends, or the position after that `$` when servers may disagree on whether text starts there.
 */
export const readAsPackage = (
  sql,
  sqlMode,
  {
    readsDollarQuotedText = false,
    overlaps = [],
    template = sql,
    exemptsAt = () => true,
  } = {}
) => {
  const reader = { sqlMode, opensDashComment: packageOpensDashComment };
  const positions = [];
  const plainMariaDbComments = [];
  const skippedByEveryMariaDb = [];
  const dollarQuotedTexts = [];
  const hiddenEnds = [];
  const overlappingSlashes = [];
  let lastTextEnd = -1;
  let skippedByEveryMariaDbUntil = 0;
  let ambiguousQuote = Number.POSITIVE_INFINITY;
  let mariaDbAmbiguousQuote = Number.POSITIVE_INFINITY;
  let stop = Number.POSITIVE_INFINITY;
  let stopEnd = Number.POSITIVE_INFINITY;

  for (let position = 0; position < sql.length; position++) {
    if (sql.charCodeAt(position) === code.questionMark) {
      positions.push(position);
      continue;
    }

    if (opensComment(sql, position)) {
      if (followsCommentEnd(sql, position, overlaps)) {
        overlappingSlashes.push(position);
        continue;
      }

      if (precedesCommentEnd(sql, position, overlaps))
        overlappingSlashes.push(position);

      const opener = openerAt(sql, position);
      const mariaDbComment =
        opener?.marker === 'M!'
          ? plainMariaDbComment(sql, opener, reader)
          : null;

      if (opener !== null && mariaDbComment === null) {
        const end =
          position < skippedByEveryMariaDbUntil || !exemptsAt(position)
            ? -1
            : endSkippedByEveryMariaDb(template, position);

        if (end !== -1) {
          skippedByEveryMariaDb.push({ start: position, end });
          skippedByEveryMariaDbUntil = end;
        }

        position = opener.digitsEnd - 1;
        continue;
      }

      if (mariaDbComment !== null) {
        plainMariaDbComments.push(mariaDbComment);
        mariaDbAmbiguousQuote = Math.min(
          mariaDbAmbiguousQuote,
          mariaDbComment.ambiguousQuote
        );
      }

      position =
        (mariaDbComment?.end ?? plainCommentEnd(sql, position + 2)) - 1;
      continue;
    }

    if (readsDollarQuotedText && sql.charCodeAt(position) === code.dollar) {
      const text = packageDollarQuotedText(sql, position, lastTextEnd);

      if (text === divergentDollarSign) {
        stop = position;
        stopEnd = position + 1;
        break;
      }

      if (text !== null) {
        dollarQuotedTexts.push({ start: position, end: text.end });
        collectHiddenEnds(sql, position, text.end, hiddenEnds);

        if (text.divergesAfter) {
          stop = position;
          stopEnd = text.end;
          break;
        }

        position = text.end - 1;
        lastTextEnd = text.end;
        continue;
      }
    }

    const end = contextEnd(sql, position, reader);

    if (end === -1) continue;

    collectHiddenEnds(sql, position, end, hiddenEnds);
    ambiguousQuote = Math.min(
      ambiguousQuote,
      ambiguousQuoteOf(sql, position, end, reader)
    );
    position = end - 1;
  }

  return {
    positions,
    plainMariaDbComments,
    skippedByEveryMariaDb,
    dollarQuotedTexts,
    hiddenEnds,
    overlappingSlashes,
    ambiguousQuote,
    mariaDbAmbiguousQuote,
    stop,
    stopEnd,
  };
};

/** The template with a space in place of the character at each position. */
export const blankCharactersAt = (sql, positions) => {
  let blanked = sql;

  for (const position of positions)
    blanked = `${blanked.slice(0, position)} ${blanked.slice(position + 1)}`;

  return blanked;
};

/** The positions of the `?` that the package reads as format does from `start` on, where it reads SQL, with the options of readAsPackage. */
export const readAsPackageFrom = (sql, sqlMode, start, options = {}) =>
  readAsPackage(sql.slice(start), sqlMode, options).positions.map(
    (position) => position + start
  );

/**
 * Reads a template as the package does, with the options of readAsPackage, and again with the slash of each overlap in `overlappingSlashes` blanked, as a server that ends a comment there and reads SQL after it does, and merges both readings. `stops` holds, for each reading, the text it read, the `$` where it stops reading, and where the text that starts there ends, or the position after that `$` when servers may disagree on whether text starts there.
 */
export const readAcrossOverlaps = (
  sql,
  sqlMode,
  overlappingSlashes,
  options = {}
) => {
  const asPackage = readAsPackage(sql, sqlMode, options);

  if (overlappingSlashes.length === 0)
    return { ...asPackage, stops: [{ sql, ...asPackage }] };

  const masked = blankCharactersAt(sql, overlappingSlashes);
  const pastOverlaps = readAsPackage(masked, sqlMode, options);
  const merged = (field) => [...asPackage[field], ...pastOverlaps[field]];

  return {
    positions: [...new Set(merged('positions'))].sort(
      (left, right) => left - right
    ),
    dollarQuotedTexts: merged('dollarQuotedTexts'),
    hiddenEnds: merged('hiddenEnds'),
    overlappingSlashes,
    ambiguousQuote: Math.min(
      asPackage.ambiguousQuote,
      pastOverlaps.ambiguousQuote
    ),
    mariaDbAmbiguousQuote: Math.min(
      asPackage.mariaDbAmbiguousQuote,
      pastOverlaps.mariaDbAmbiguousQuote
    ),
    stop: Math.max(asPackage.stop, pastOverlaps.stop),
    stops: [
      { sql, ...asPackage },
      { sql: masked, ...pastOverlaps },
    ],
  };
};

/** Reads a template as the README says toPositional does: with dollar-quoted text, across the overlaps, and converts the placeholders of both readings. */
export const readAsToPositional = (sql, sqlMode, overlappingSlashes) =>
  readAcrossOverlaps(sql, sqlMode, overlappingSlashes, {
    readsDollarQuotedText: true,
  });

/** Where a server that ends a comment at the overlapping slash ends it: the `*` of a `*\/*`, or the `*` after the slash of a `/*\/`. */
export const commentEndAt = (sql, slash) =>
  sql.charCodeAt(slash - 1) === code.asterisk ? slash - 1 : slash + 1;

/**
 * Reads a template as the package does, with the options of readAsPackage, as a server that ends a comment at the overlapping slash reads it up to a second overlap: with that slash blanked, and with the `*` right after a `/*\/`, which that server reads as SQL, MY_LEX_END_LONG_COMMENT and consume_comment, cited on readAsServer and nestingCommentEnd.
 */
export const readPastOverlap = (sql, sqlMode, slash, options = {}) => {
  const commentEnd = commentEndAt(sql, slash);
  const blanked =
    commentEnd > slash && sql.charCodeAt(commentEnd + 2) === code.asterisk
      ? [slash, commentEnd + 2]
      : [slash];

  return readAsPackage(blankCharactersAt(sql, blanked), sqlMode, {
    ...options,
    template: sql,
  });
};

/**
 * Where the README stops vouching that the package reads the template as servers do: at a second `*\/*` or `/*\/`, or at a `*\/` that a reading hides after the first, where the first is one at which a server ends a comment. Infinity when there is none.
 */
export const overlapLimit = (sql, serverReads, packageReads) => {
  let first = Number.POSITIVE_INFINITY;

  for (const { commentEnds } of serverReads)
    for (const end of commentEnds)
      if (
        end < first &&
        (sql.charCodeAt(end + 2) === code.asterisk ||
          sql.charCodeAt(end - 1) === code.slash)
      )
        first = end;

  if (first === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;

  let limit = Number.POSITIVE_INFINITY;

  for (
    let found = sql.indexOf('*/', first + 1);
    found !== -1 && found < limit;
    found = sql.indexOf('*/', found + 1)
  ) {
    if (sql.charCodeAt(found + 2) === code.asterisk) limit = found;
    else if (sql.charCodeAt(found - 1) === code.slash) limit = found - 1;
  }

  for (const { hiddenEnds } of [...serverReads, ...packageReads])
    for (const end of hiddenEnds)
      if (end > first + 1 && end < limit) limit = end;

  return limit;
};
