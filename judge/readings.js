// The judge's own reading of where a template holds parameters, given which executable comments and optimizer hints the reader runs: a reader of the package's documented reading, or a server of a family and version
const versionDigits = 5;

const isDigit = (character) => character >= '0' && character <= '9';

const quotedEnd = (sql, start, readsBackslashEscapes) => {
  const quote = sql[start];

  for (let position = start + 1; position < sql.length; position++) {
    const character = sql[position];

    if (readsBackslashEscapes && character === '\\') position++;
    else if (character === quote && sql[position + 1] === quote) position++;
    else if (character === quote) return position + 1;
  }

  return sql.length;
};

const lineEnd = (sql, start) => {
  const lineBreak = sql.indexOf('\n', start);

  return lineBreak === -1 ? sql.length : lineBreak + 1;
};

/** The end of the string, quoted name, or line comment that starts at the position, or -1 when none starts there. */
const contextEnd = (sql, position, { ansiQuotes, noBackslashEscapes }) => {
  const character = sql[position];

  if (character === "'" || (character === '"' && !ansiQuotes))
    return quotedEnd(sql, position, !noBackslashEscapes);
  if (character === '`' || character === '"')
    return quotedEnd(sql, position, false);
  if (character === '#') return lineEnd(sql, position + 1);
  if (
    character === '-' &&
    sql[position + 1] === '-' &&
    (position + 2 === sql.length || sql.charCodeAt(position + 2) <= 32)
  )
    return lineEnd(sql, position + 2);

  return -1;
};

const commentEnd = (sql, start) => {
  const end = sql.indexOf('*/', start);

  return end === -1 ? sql.length : end + 2;
};

const markerAt = (sql, start) => {
  const character = sql[start + 2];

  if (character === '!' || character === '+') return character;
  if (character === 'M' && sql[start + 3] === '!') return 'M!';

  return null;
};

/** The executable comment or optimizer hint that opens at the position, with its marker, whether a second `!` reverses its version, and the digits of its version, or null. */
const openerAt = (sql, start) => {
  if (sql[start] !== '/' || sql[start + 1] !== '*') return null;

  const marker = markerAt(sql, start);

  if (marker === null) return null;

  let end = start + 2 + marker.length;
  const isReversed = marker !== '+' && sql[end] === '!';

  if (isReversed) end++;

  const digitsStart = end;

  if (marker !== '+') while (isDigit(sql[end])) end++;

  return {
    start,
    end,
    marker,
    isReversed,
    digits: sql.slice(digitsStart, end),
  };
};

const isVersioned = (opener) => opener.digits.length >= versionDigits;

const skippedEnd = (sql, opener, nests) => {
  if (!nests) return commentEnd(sql, opener.end);

  for (let position = opener.end; position < sql.length;) {
    const end = sql.indexOf('*/', position);
    const nested = sql.indexOf('/*', position);

    if (end === -1) return sql.length;
    if (nested === -1 || end < nested) return end + 2;

    position = commentEnd(sql, nested + 2);
  }

  return sql.length;
};

/**
 * Reads a template as a reader that runs the comments `runs` accepts, such as a server's reading, and returns the positions of the `?` it reads as parameters and the spans of the executable comments and hints it skips.
 *
 * A comment that runs inside another adds no level, so the first `*\/` ends both. A skipped comment that `nests` accepts holds comments one level deep, and any other ends at its first `*\/`.
 */
export const readParameters = (sql, sqlMode, { runs, nests }) => {
  const positions = [];
  const skipped = [];
  let isRunning = false;

  for (let position = 0; position < sql.length; position++) {
    const character = sql[position];

    if (character === '?') {
      positions.push(position);
      continue;
    }

    if (character === '*' && sql[position + 1] === '/' && isRunning) {
      isRunning = false;
      position++;
      continue;
    }

    const opener = openerAt(sql, position);

    if (opener !== null && runs(opener)) {
      isRunning = true;
      position = opener.end - 1;
      continue;
    }

    if (opener !== null) {
      const end = skippedEnd(sql, opener, nests(opener));

      skipped.push({ start: position, end });
      position = end - 1;
      continue;
    }

    const end =
      character === '/' && sql[position + 1] === '*'
        ? commentEnd(sql, position + 2)
        : contextEnd(sql, position, sqlMode);

    if (end !== -1) position = end - 1;
  }

  return { positions, skipped };
};

/** Where every server ends a `/*M!` comment, at a `*\/` right before `*` that no comment opens before and no string, quoted name, or line comment hides, or -1. */
const plainMariaDbCommentEnd = (sql, opener, sqlMode) => {
  for (let position = opener.end; position < sql.length; position++) {
    if (sql[position] === '*' && sql[position + 1] === '/')
      return sql[position + 2] === '*' ? position + 2 : -1;
    if (sql[position] === '/' && sql[position + 1] === '*') return -1;

    const end = contextEnd(sql, position, sqlMode);

    if (end === -1) continue;

    const inside = sql.slice(position + 1, end - 1);

    if (inside.includes('*/') || (isVersioned(opener) && inside.includes('/*')))
      return -1;

    position = end - 1;
  }

  return -1;
};

/**
 * Reads a template as the README says the package does: it runs every executable comment and hint, except a `/*M!` comment that every server ends right before `*`, which it reads as MySQL's plain comment. Returns the positions of the parameters and the spans of those plain comments, with their openers.
 */
export const readAsPackage = (sql, sqlMode = {}) => {
  const plainComments = [];
  const { positions } = readParameters(sql, sqlMode, {
    runs: (opener) => {
      if (opener.marker !== 'M!') return true;

      const end = plainMariaDbCommentEnd(sql, opener, sqlMode);

      if (end === -1) return true;

      plainComments.push({ opener, end });

      return false;
    },
    nests: () => false,
  });

  return { positions, plainComments };
};

/**
 * Which executable comments and hints a server of the family and version runs, as the eight servers of the judge do.
 *
 * No server reads a parameter in a hint. MySQL skips every `/*M!` comment, and reads six digits of a version from 8.4, five before. MariaDB skips a `/*!` comment of a version from 50700 to 99999, and from 13.0 runs a `/*!!` or `/*M!!` comment only when its own version is lower than the comment's. Elsewhere a second `!` starts the text of the comment.
 */
export const serverReading = (family, version) => {
  const readsSixDigits = family === 'MariaDB' || version >= 80_400;
  const readsReversed = family === 'MariaDB' && version >= 130_000;
  const runs = ({ marker, isReversed, digits }) => {
    if (marker === '+' || (marker === 'M!' && family === 'MySQL')) return false;
    if (isReversed && readsReversed)
      return (
        digits.length < versionDigits || version < Number(digits.slice(0, 6))
      );
    if (isReversed || digits.length < versionDigits) return true;

    const required = Number(digits.slice(0, readsSixDigits ? 6 : 5));

    if (
      family === 'MariaDB' &&
      marker === '!' &&
      required >= 50_700 &&
      required <= 99_999
    )
      return false;

    return required <= version;
  };
  const nests = (opener) => {
    if (opener.marker === '+' || !isVersioned(opener)) return false;
    if (family === 'MySQL') return opener.marker === '!' && !opener.isReversed;

    return !opener.isReversed || readsReversed;
  };

  return { runs, nests };
};
