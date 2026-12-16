import { readGuideHeadings } from '../headings.js';
import { errorCodes } from '../refusals.js';
import { formatValuesOf, mapCallbacks } from './calls.js';
import {
  hasSqlStringMethod,
  isDateOrTemporal,
  isList,
  isListBufferOrDate,
  isObject,
  isUnmarkedObject,
  typeOf,
} from './kinds.js';
import { constant, tag, tagsOf } from './values.js';

const { ambiguousSql, invalidArgument, invalidValue } = errorCodes;
const placements = new WeakMap();
const positionInMessage = /at position (\d+)/;
const positionsInMessage = /at position (\d+)/g;
const executableOpener = /^\/\*(?:[!+]|M!)/;
const executableOpeners = /\/\*(?:[!+]|M!)/g;
// MariaDB reads five digits, or six when a sixth digit follows them
const commentVersion = /^\d{5}\d?/;
const nameCharacter = /[\w$]/;
const joinsDollar = /[A-Za-z_$@]/;
const dollarTag = /^\$\w*\$/;
const mySqlVersion = /^\d{5}/;
// MariaDB 13.0 also reads /*!!NNNNN and /*M!!NNNNN as versioned, running them only before that version
const mariaDbVersion = /^!?\d{5}/;
const lineCommentAfterDashes = /^--(?:[\x00-\x20]|$)/;

const takingSettings = [
  'format',
  'escape',
  'arrayToList',
  'dateToString',
  'temporalToString',
  'objectToValues',
];

const hasTag = (callArguments, wanted) =>
  (tagsOf(Object.values(callArguments)) & wanted) !== 0;

const setsOwnFlag = (sqlMode, name) =>
  typeof sqlMode === 'object' &&
  sqlMode !== null &&
  Object.hasOwn(sqlMode, name) &&
  sqlMode[name] === true;

/** Where a string or quoted name that opens at `start` ends, as the SQL mode reads it. */
const quotedEnd = (sql, start, readsEscapes) => {
  const quote = sql[start];

  for (let position = start + 1; position < sql.length; position++) {
    if (readsEscapes && sql[position] === '\\') position++;
    else if (sql[position] === quote) {
      if (sql[position + 1] !== quote) return position + 1;

      position++;
    }
  }

  return sql.length;
};

// "Executable comments": whether format, reading the query in the call's SQL mode, opens a comment at the / of a */* or at a /*/ before `end`, where a server may end a comment and read SQL. It reads past strings, quoted names, line comments, and plain comments, and reads an executable comment or optimizer hint as SQL.
const opensCommentAtOverlap = (sql, end, sqlMode) => {
  const ansiQuotes = setsOwnFlag(sqlMode, 'ansiQuotes');
  const noBackslashEscapes = setsOwnFlag(sqlMode, 'noBackslashEscapes');

  for (let position = 0; position < end; position++) {
    const character = sql[position];

    if (character === "'" || character === '"' || character === '`') {
      const readsEscapes =
        character !== '`' &&
        !noBackslashEscapes &&
        !(ansiQuotes && character === '"');

      position = quotedEnd(sql, position, readsEscapes) - 1;
    } else if (
      character === '#' ||
      lineCommentAfterDashes.test(sql.slice(position, position + 3))
    ) {
      const lineBreak = sql.indexOf('\n', position);

      position = lineBreak === -1 ? sql.length : lineBreak;
    } else if (character === '/' && sql[position + 1] === '*') {
      if (sql[position - 1] === '*' || sql[position + 2] === '/') return true;
      if (executableOpener.test(sql.slice(position, position + 4))) continue;

      const commentEnd = sql.indexOf('*/', position + 2);

      if (commentEnd === -1) return false;

      position = commentEnd + 1;
    }
  }

  return false;
};

// "Executable comments": whether format, reading the query in the call's SQL mode from `start`, reads a ? as SQL. It reads past strings, quoted names, line comments, and plain comments, a /*M! comment that ends right before * among them, and reads an executable comment or optimizer hint as SQL.
const readsPlaceholderFrom = (sql, start, sqlMode) => {
  const ansiQuotes = setsOwnFlag(sqlMode, 'ansiQuotes');
  const noBackslashEscapes = setsOwnFlag(sqlMode, 'noBackslashEscapes');

  for (let position = start; position < sql.length; position++) {
    const character = sql[position];

    if (character === '?') return true;
    if (character === "'" || character === '"' || character === '`') {
      const readsEscapes =
        character !== '`' &&
        !noBackslashEscapes &&
        !(ansiQuotes && character === '"');

      position = quotedEnd(sql, position, readsEscapes) - 1;
    } else if (
      character === '#' ||
      lineCommentAfterDashes.test(sql.slice(position, position + 3))
    ) {
      const lineBreak = sql.indexOf('\n', position);

      position = lineBreak === -1 ? sql.length : lineBreak;
    } else if (character === '/' && sql[position + 1] === '*') {
      const commentEnd = sql.indexOf('*/', position + 2);
      const isPlain =
        !executableOpener.test(sql.slice(position, position + 4)) ||
        (sql.startsWith('/*M!', position) && sql[commentEnd + 2] === '*');

      if (isPlain) position = commentEnd === -1 ? sql.length : commentEnd + 1;
    }
  }

  return false;
};

// A ? that one of these follows is no parameter: ident_map, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/strings/sql_chars.cc#L100-L122
const isNameCharacter = (character) =>
  character !== undefined &&
  (nameCharacter.test(character) || character.charCodeAt(0) >= 128);

// Where a comment that a server skips, from `start` on, ends: at the first */, past the comments nested one level in it when it `nests`
const skippedCommentEnd = (sql, start, nests) => {
  let position = start;

  for (;;) {
    const end = sql.indexOf('*/', position);
    const nested = nests ? sql.indexOf('/*', position) : -1;

    if (end === -1) return sql.length;
    if (nested === -1 || end < nested) return end + 2;

    const nestedEnd = sql.indexOf('*/', nested + 2);

    if (nestedEnd === -1) return sql.length;

    position = nestedEnd + 2;
  }
};

// "Executable comments": whether MySQL, or MariaDB when the `reading` is of MariaDB, reads a placeholder that format leaves from `start` on, `depth` running comments deep, in any reading its versions may make. Each versioned comment runs or is skipped, a hint ends at its first */, MySQL before 8.1 reads $tag$ as a name and later ones as the start of dollar-quoted text, and neither a run of three ?, which format never fills, nor a ? that a name character follows is a placeholder
const serverReadsPlaceholderFrom = (reading, start, depth) => {
  const { sql, sqlMode, isMariaDb } = reading;
  const ansiQuotes = setsOwnFlag(sqlMode, 'ansiQuotes');
  const noBackslashEscapes = setsOwnFlag(sqlMode, 'noBackslashEscapes');
  const version = isMariaDb ? mariaDbVersion : mySqlVersion;
  let runningDepth = depth;

  for (let position = start; position < sql.length; position++) {
    const character = sql[position];

    if (character === '?') {
      let runEnd = position + 1;

      while (sql[runEnd] === '?') runEnd++;

      if (
        runEnd - position === 2 ||
        (runEnd - position === 1 && !isNameCharacter(sql[runEnd]))
      )
        return true;

      position = runEnd - 1;
    } else if (character === "'" || character === '"' || character === '`') {
      const readsEscapes =
        character !== '`' &&
        !noBackslashEscapes &&
        !(ansiQuotes && character === '"');

      position = quotedEnd(sql, position, readsEscapes) - 1;
    } else if (
      character === '#' ||
      lineCommentAfterDashes.test(sql.slice(position, position + 3))
    ) {
      const lineBreak = sql.indexOf('\n', position);

      position = lineBreak === -1 ? sql.length : lineBreak;
    } else if (
      character === '$' &&
      !isMariaDb &&
      !joinsDollar.test(sql[position - 1] ?? ' ')
    ) {
      const textTag = dollarTag.exec(sql.slice(position))?.[0];

      if (textTag !== undefined) {
        const closing = sql.indexOf(textTag, position + textTag.length);

        if (serverReadsPlaceholderFrom(reading, position + 1, runningDepth))
          return true;
        if (closing === -1) return false;

        position = closing + textTag.length - 1;
      }
    } else if (
      character === '*' &&
      sql[position + 1] === '/' &&
      runningDepth > 0
    ) {
      runningDepth--;
      position++;
    } else if (character === '/' && sql[position + 1] === '*') {
      const opensMariaDbComment = sql.startsWith('M!', position + 2);
      const contentStart = position + (opensMariaDbComment ? 4 : 3);

      if (sql[position + 2] !== '!' && !(isMariaDb && opensMariaDbComment))
        position = skippedCommentEnd(sql, position + 2, false) - 1;
      else if (version.test(sql.slice(contentStart))) {
        if (serverReadsPlaceholderFrom(reading, contentStart, runningDepth + 1))
          return true;

        position = skippedCommentEnd(sql, position + 2, true) - 1;
      } else {
        runningDepth++;
        position = contentStart - 1;
      }
    }
  }

  return false;
};

// Whether a server reads a placeholder past the */ or /* at `delimiter`, inside as many running comments as there are executable comments and hints before it, or fewer. A server that skips a comment nests one at a hidden /*, and reads on once both end
const serverReadsPlaceholderPast = (sql, delimiter, sqlMode) => {
  const openers = sql.slice(0, delimiter).match(executableOpeners)?.length ?? 0;
  const start = sql.startsWith('/*', delimiter)
    ? skippedCommentEnd(sql, skippedCommentEnd(sql, delimiter + 2, false), true)
    : delimiter + 2;

  for (let depth = 0; depth <= openers; depth++)
    if (
      serverReadsPlaceholderFrom(
        { sql, sqlMode, isMariaDb: false },
        start,
        depth
      ) ||
      serverReadsPlaceholderFrom(
        { sql, sqlMode, isMariaDb: true },
        start,
        depth
      )
    )
      return true;

  return false;
};

// "Executable comments": past the */ or /* at `delimiter` that a string, identifier, or line comment hides, a ? that format does not read but a server reads as a parameter: past a comment, dollar-quoted text, or, under noBackslashEscapes, a backslash
const readsPastHiddenDelimiter = (sql, delimiter, sqlMode) => {
  const after = delimiter + 2;

  return (
    sql.includes('?', after) &&
    !readsPlaceholderFrom(sql, after, sqlMode) &&
    (sql.includes('/*', after) ||
      sql.includes('$', after) ||
      (setsOwnFlag(sqlMode, 'noBackslashEscapes') &&
        sql.includes('\\', after))) &&
    serverReadsPlaceholderPast(sql, delimiter, sqlMode)
  );
};

// Where MariaDB 10.0.7 and later end a /*! comment they skip, one from version 50700 to 99999 but 99997, which MariaDB with Galera runs, or -1: at the first */ outside the comments nested one level in it
const endSkippedByMariaDb = (sql, opener) => {
  // The / of a /*! right after * may end a comment that MariaDB runs
  if (sql[opener - 1] === '*') return -1;

  const version = Number(commentVersion.exec(sql.slice(opener + 3))?.[0]);

  if (!(version >= 50700 && version <= 99999 && version !== 99997)) return -1;

  let position = opener + 3;

  for (;;) {
    const end = sql.indexOf('*/', position);
    const nested = sql.indexOf('/*', position);

    if (end === -1) return sql.length;
    if (nested === -1 || end < nested) return end + 2;

    const nestedEnd = sql.indexOf('*/', nested + 2);

    if (nestedEnd === -1) return sql.length;

    position = nestedEnd + 2;
  }
};

const isSkippedByMariaDb = (sql, position) => {
  for (
    let opener = sql.lastIndexOf('/*!', position);
    opener !== -1;
    opener = opener === 0 ? -1 : sql.lastIndexOf('/*!', opener - 1)
  )
    if (position < endSkippedByMariaDb(sql, opener)) return true;

  return false;
};

// "Executable comments": a ? inside a /*M! comment that ends right before *, which MySQL reads as a plain comment and a current or later MariaDB runs, outside a /*! comment that every MariaDB skips
const isInPlainMariaDbComment = (sql, placeholder, opener) => {
  const end = sql.indexOf('*/', opener + 4);

  return (
    sql.startsWith('/*M!', opener) &&
    sql[end + 2] === '*' &&
    placeholder > opener &&
    placeholder < end &&
    sql[placeholder] === '?' &&
    !isSkippedByMariaDb(sql, opener)
  );
};

const isNotFinite = (value) =>
  typeof value === 'number' && !Number.isFinite(value);

const columnValuesOf = (object) =>
  object instanceof Map ? Array.from(object.values()) : Object.values(object);

/** A value and, for a list, its items at every depth: an object inside a list is written as its text. */
const itemsAtEveryDepth = (value) =>
  isList(value)
    ? [value, ...Array.from(value).flatMap(itemsAtEveryDepth)]
    : [value];

/** Each value 2.x writes as a value: the ones the call places, and the columns of the objects it expands, with the items of their lists. */
const writtenValuesOf = ({ values, pairs, expanded }) =>
  [...values, ...pairs, ...expanded.flatMap(columnValuesOf)].flatMap(
    itemsAtEveryDepth
  );

/** Each name of a list given where a name goes, at every depth, as `escapeId` and `??` quote it. */
const namesIn = (value) =>
  Array.isArray(value) ? Array.from(value, namesIn).flat() : [value];

/** Each name 2.x writes: the ones the call places, and the keys of each `Map` it expands. */
const namesOf = ({ names, expanded }) => [
  ...names.flatMap(namesIn),
  ...expanded
    .filter((object) => object instanceof Map)
    .flatMap((map) => Array.from(map.keys())),
];

/** Whether the text of a value is its own: making it does not throw, and gives something else than `fallback`. */
const hasOwnText = (value, fallback) => {
  try {
    return String(value) !== fallback;
  } catch {
    return false;
  }
};

/** "A value with no name of its own": `undefined`, `null`, a boolean, a `Symbol`, or an object or function whose text is missing, is its source code, or is only its type. */
const hasNoOwnName = (value) => {
  if (
    value === undefined ||
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'symbol'
  )
    return true;
  if (typeof value === 'function')
    return !hasOwnText(value, Function.prototype.toString.call(value));

  return isObject(value) && !hasOwnText(value, typeOf(value));
};

/** "A toSqlString result that is not SQL": a string, a finite number, a boolean, a `bigint`, `null`, and an object with text of its own other than a date and a Temporal value are SQL. */
const isSql = (result) => {
  if (
    result === null ||
    typeof result === 'string' ||
    typeof result === 'boolean' ||
    typeof result === 'bigint'
  )
    return true;
  if (typeof result === 'number') return Number.isFinite(result);
  return (
    isObject(result) &&
    !isDateOrTemporal(result) &&
    hasOwnText(result, typeOf(result))
  );
};

/** A method that throws throws its own error, which no entry explains. */
const returnsNotSql = (value) => {
  if (!hasSqlStringMethod(value)) return false;

  try {
    return !isSql(value.toSqlString());
  } catch {
    return false;
  }
};

/** "A list as the value of a column": a list of one value still sets the column to that value, at every depth. */
const holdsOneValue = (value) => {
  if (!isList(value)) return true;

  const items = Array.from(value);

  return items.length === 1 && holdsOneValue(items[0]);
};

/** "A list, a buffer, or a date in a SET clause" and "A list as the value of a column": a list that holds raw SQL, or with the unsafe use `toSqlString` an object with that method, is still written, both where a SET clause expects pairs and bound to `column = ?`. */
const holdsSql = (list) =>
  Array.from(list).some((item) =>
    isList(item) ? holdsSql(item) : hasSqlStringMethod(item)
  );

const holdsTag = (wanted) => (_shape, callArguments) =>
  hasTag(callArguments, wanted);

/** Where the call places each value, read once for all the 2.x calls that translate it. */
const placementOf = (shape, callArguments) => {
  let placement = placements.get(callArguments);

  if (placement === undefined) {
    placement = shape.placed(callArguments);
    placements.set(callArguments, placement);
  }

  return placement;
};

const placing = (test) => (shape, callArguments) =>
  test(placementOf(shape, callArguments), callArguments);

/**
 * The guide entry that explains each error 2.x throws where 1.x writes: its code, the start of its message, the 1.x calls the entry covers, and whether the call, or the error, holds what the entry says 2.x refuses, as the entry names it.
 *
 * A row that reads where values land knows where each one goes, but not which one 2.x refused. An error that matches no row is unexplained.
 */
const explainedErrors = [
  {
    code: invalidArgument,
    message: /^argument sql must be a string$/,
    calls: ['format'],
    heading: 'Query',
    holds: holdsTag(tag.queryNotString),
  },
  {
    code: invalidArgument,
    message:
      /^argument values must be an array, or undefined for no values, received (?:null|object|string|number|bigint|boolean|symbol|function)$/,
    calls: ['format'],
    heading: 'Values',
    holds: (_shape, callArguments) => {
      const values = formatValuesOf(callArguments);

      return values !== undefined && !Array.isArray(values);
    },
  },
  {
    code: invalidArgument,
    message: /^timezone must be /,
    calls: takingSettings,
    heading: 'timezone',
    holds: holdsTag(tag.refusedTimezone),
  },
  {
    code: invalidArgument,
    message: /^sqlMode\b/,
    calls: [...takingSettings, 'toPositional'],
    heading: 'sqlMode',
    holds: holdsTag(tag.refusedSqlMode),
  },
  {
    code: invalidArgument,
    message: /^argument options must name the columns to expand, /,
    calls: [
      'format',
      'escape',
      'map(escape)',
      'escapeId',
      'arrayToList',
      'objectToValues',
    ],
    heading: 'expand',
    holds: holdsTag(tag.markWithoutColumns),
  },
  {
    code: ambiguousSql,
    message: /^argument sql has a quote after an odd number of backslashes /,
    calls: ['format'],
    heading: 'Executable comments',
    holds: (_shape, callArguments, error) =>
      opensCommentAtOverlap(
        callArguments.sql.build(),
        Number(positionInMessage.exec(error.message)[1]),
        callArguments.sqlMode.build()
      ),
  },
  {
    code: ambiguousSql,
    message:
      /^argument sql has (?:\*\/|\/\*) at position \d+ in a string, identifier, or line comment inside an executable comment or optimizer hint, /,
    calls: ['format'],
    heading: 'Executable comments',
    holds: (_shape, callArguments, error) =>
      readsPastHiddenDelimiter(
        callArguments.sql.build(),
        Number(positionInMessage.exec(error.message)[1]),
        callArguments.sqlMode.build()
      ),
  },
  {
    code: ambiguousSql,
    message:
      /^argument sql has a placeholder at position \d+ inside the \/\*M! comment at position \d+, /,
    calls: ['format'],
    heading: 'Executable comments',
    holds: (_shape, callArguments, error) => {
      const [placeholder, opener] = Array.from(
        error.message.matchAll(positionsInMessage),
        (match) => Number(match[1])
      );

      return isInPlainMariaDbComment(
        callArguments.sql.build(),
        placeholder,
        opener
      );
    },
  },
  {
    code: invalidValue,
    message: /^a value is the number (?:NaN|Infinity|-Infinity), /,
    calls: ['format', 'escape', 'map(escape)', 'arrayToList', 'objectToValues'],
    heading: 'NaN and Infinity',
    holds: placing((placement) => writtenValuesOf(placement).some(isNotFinite)),
  },
  {
    code: invalidValue,
    message:
      /^an object expanded into key = value pairs has no column to set: /,
    calls: ['objectToValues'],
    heading: 'objectToValues',
    holds: placing(({ expanded }) =>
      expanded.some((object) =>
        columnValuesOf(object).every((value) => typeof value === 'function')
      )
    ),
  },
  {
    code: invalidValue,
    message:
      /^an object where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs is not marked to expand, /,
    calls: ['format'],
    heading: 'stringifyObjects: true',
    holds: placing(
      ({ pairs }, callArguments) =>
        Boolean(callArguments.stringifyObjects.build()) &&
        pairs.some(isUnmarkedObject)
    ),
  },
  {
    code: invalidValue,
    message:
      /^a key of an object expanded into key = value pairs holds a list of zero or several values, /,
    calls: ['format', 'escape', 'map(escape)', 'objectToValues'],
    heading: 'A list as the value of a column',
    holds: placing(({ expanded }) =>
      expanded.some((object) => !columnValuesOf(object).every(holdsOneValue))
    ),
  },
  {
    code: invalidValue,
    message:
      /^a value bound to column = \? in a SET or ON DUPLICATE KEY UPDATE clause is a list of zero or several values, /,
    calls: ['format'],
    heading: 'A list as the value of a column',
    holds: placing(({ columnValues }) =>
      columnValues.some(
        (value) => isList(value) && !holdsOneValue(value) && !holdsSql(value)
      )
    ),
  },
  {
    code: invalidValue,
    message:
      /^a list, a buffer, or a date where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs /,
    calls: ['format'],
    heading: 'A list, a buffer, or a date in a SET clause',
    holds: placing(({ pairs }) =>
      pairs.some(
        (value) =>
          isListBufferOrDate(value) && !(isList(value) && holdsSql(value))
      )
    ),
  },
  {
    code: invalidValue,
    message: /^an identifier has no name of its own, /,
    calls: ['format', 'escapeId', 'escape', 'map(escape)', 'objectToValues'],
    heading: 'A value with no name of its own',
    holds: placing((placement) => namesOf(placement).some(hasNoOwnName)),
  },
  {
    code: invalidValue,
    message:
      /^a toSqlString method returned a value that cannot be written as SQL, /,
    calls: ['format', 'escape'],
    heading: 'A toSqlString result that is not SQL',
    holds: placing((placement) =>
      writtenValuesOf(placement).some(returnsNotSql)
    ),
  },
];

const ownSqlMode = constant({});
const localTimezone = constant('local');

/** Each output 2.x changed on purpose, with the guide entry that documents it: the calls it applies to, and how it restates the 1.x call into one that writes what the entry says 2.x writes. */
export const documentedChanges = [
  {
    heading: 'sqlMode',
    reason:
      'an inherited ansiQuotes no longer counts, so 2.x reads the SQL mode as 1.x read one without it',
    applies: (_shape, callArguments) =>
      hasTag(callArguments, tag.inheritedSqlMode),
    restate: ({ callArguments, dialect }) => ({
      callArguments: { ...callArguments, sqlMode: ownSqlMode },
      dialect,
    }),
  },
  {
    heading: 'A function passed to map',
    reason:
      'escape passed straight to map read the list as the timezone and threw for a date, where the wrapped call writes it in local time',
    applies: (shape) => shape.name === 'map(escape)',
    restate: ({ callArguments, dialect }) => ({
      callArguments: {
        ...callArguments,
        callback: mapCallbacks.withoutTimezone,
      },
      dialect,
    }),
  },
  {
    heading: 'dateToString',
    reason:
      'with the timezone left out, escape writes local time, where dateToString threw a TypeError',
    applies: (shape, callArguments) =>
      shape.name === 'dateToString' &&
      callArguments.timezone.build() === undefined,
    restate: ({ callArguments, dialect }) => ({
      callArguments: { ...callArguments, timezone: localTimezone },
      dialect,
    }),
  },
  {
    heading: 'An object with a toSqlString method',
    reason:
      'expand marks an object with a toSqlString method like any other object, where 1.x threw a TypeError',
    applies: (_shape, callArguments) =>
      hasTag(callArguments, tag.sqlStringMarked),
    restate: ({ callArguments }) => ({ callArguments, dialect: 'restated' }),
  },
  {
    heading: 'An object with a toSqlString method',
    reason:
      'a mark built by hand around an object with a toSqlString method is a mark wherever format and escape expand a mark, and they expand its object without the method',
    applies: (_shape, callArguments) =>
      hasTag(callArguments, tag.handBuiltMark),
    restate: ({ callArguments }) => ({ callArguments, dialect: 'restated' }),
  },
];

export const findErrorEntry = (shape, callArguments, error) =>
  explainedErrors.find(
    (row) =>
      row.code === error.code &&
      row.calls.includes(shape.name) &&
      row.message.test(error.message) &&
      row.holds(shape, callArguments, error)
  );

export const findDocumentedChanges = (shape, callArguments) =>
  documentedChanges.filter((change) => change.applies(shape, callArguments));

/** Returns the headings that the tables above name but the guide no longer has. */
export const findMissingHeadings = async () => {
  const headings = await readGuideHeadings();
  const named = new Set([
    ...explainedErrors.map((row) => row.heading),
    ...documentedChanges.map((change) => change.heading),
  ]);

  return Array.from(named).filter((name) => !headings.has(name));
};
