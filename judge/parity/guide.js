import { readFile } from 'node:fs/promises';
import { formatValuesOf, mapCallbacks } from './calls.js';
import { constant, tag } from './values.js';

const invalidArgument = 'ERR_SQL_ESCAPER_INVALID_ARGUMENT';
const invalidValue = 'ERR_SQL_ESCAPER_INVALID_VALUE';
const heading = /^#{1,6} (.+)$/gm;
const expandSymbol = Symbol.for('sql-escaper.expand');

const takingSettings = [
  'format',
  'escape',
  'arrayToList',
  'dateToString',
  'temporalToString',
  'objectToValues',
];

const tagsOf = (args) =>
  Object.values(args).reduce((tags, item) => tags | item.tags, tag.none);

const hasTag = (args, wanted) => (tagsOf(args) & wanted) !== 0;

const typeOf = (value) => Object.prototype.toString.call(value);

const isObject = (value) => typeof value === 'object' && value !== null;

const isMark = (value) =>
  isObject(value) &&
  Object.hasOwn(value, expandSymbol) &&
  value[expandSymbol] === true;

const isList = (value) => Array.isArray(value) || value instanceof Set;

const isListBufferOrDate = (value) =>
  isList(value) ||
  value instanceof Uint8Array ||
  typeOf(value) === '[object Date]' ||
  typeOf(value).startsWith('[object Temporal.');

const hasSqlStringMethod = (value) =>
  isObject(value) && typeof value.toSqlString === 'function';

const isNotFinite = (value) =>
  typeof value === 'number' && !Number.isFinite(value);

const childrenOf = (value) => {
  if (isList(value)) return Array.from(value);
  if (value instanceof Map) return Array.from(value.values());

  return isObject(value) ? Object.values(value) : [];
};

const reaches = (value, test) =>
  test(value) || childrenOf(value).some((child) => reaches(child, test));

/** The object or the `Map` that `expand` marks, or the value itself. */
const expandedOf = (value) => (isMark(value) ? value.value : value);

const expandedIn = (written) =>
  written
    .map(expandedOf)
    .filter((value) => isObject(value) && !isListBufferOrDate(value));

const columnValuesOf = (object) =>
  object instanceof Map ? Array.from(object.values()) : Object.values(object);

/** Each name of a list given where a name goes, at every depth, as `escapeId` and `??` quote it. */
const namesIn = (value) =>
  Array.isArray(value) ? Array.from(value, namesIn).flat() : [value];

const mapKeysIn = (written) =>
  expandedIn(written)
    .filter((object) => object instanceof Map)
    .flatMap((map) => Array.from(map.keys()));

/** "A value with no name of its own": `undefined`, `null`, a boolean, a `Symbol`, or an object or function whose text is missing, is its source code, or is only its type. */
const hasNoOwnName = (value) => {
  if (
    value === undefined ||
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'symbol'
  )
    return true;
  if (!isObject(value) && typeof value !== 'function') return false;

  let text;

  try {
    text = String(value);
  } catch {
    return true;
  }

  return (
    text ===
    (typeof value === 'function'
      ? Function.prototype.toString.call(value)
      : typeOf(value))
  );
};

/** "A key holding a list": a list of one value still sets the column to that value, at every depth. */
const holdsOneValue = (value) => {
  if (!isList(value)) return true;

  const items = Array.from(value);

  return items.length === 1 && holdsOneValue(items[0]);
};

/** "A list, a buffer, or a date in a SET clause": a list that holds raw SQL, or with the unsafe use `toSqlString` an object with that method, is still written. */
const holdsSql = (list) =>
  Array.from(list).some((item) =>
    isList(item) ? holdsSql(item) : hasSqlStringMethod(item)
  );

/** "stringifyObjects: true": an object or a `Map` not marked with `expand`, other than the lists, buffers, and dates of an entry of their own, and the objects whose SQL the unsafe use `toSqlString` writes. */
const isUnmarkedObject = (value) =>
  isObject(value) &&
  !isMark(value) &&
  !isListBufferOrDate(value) &&
  !hasSqlStringMethod(value);

const holdsTag = (wanted) => (_shape, args) => hasTag(args, wanted);

const writes = (test) => (shape, args) => shape.written(args).some(test);

/**
 * The guide entry that explains each error 2.0 throws where 1.10.3 writes: its code, the start of its message, the 1.x calls the entry covers, and whether a call holds the values the entry says 2.0 refuses, as the entry names them.
 *
 * An error that matches no row is unexplained.
 */
export const explainedErrors = [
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
    holds: (_shape, args) => {
      const values = formatValuesOf(args);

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
    code: invalidValue,
    message: /^a value is the number (?:NaN|Infinity|-Infinity), /,
    calls: ['format', 'escape', 'map(escape)', 'arrayToList', 'objectToValues'],
    heading: 'NaN and Infinity',
    holds: writes((value) => reaches(value, isNotFinite)),
  },
  {
    code: invalidValue,
    message:
      /^an object expanded into key = value pairs has no column to set: /,
    calls: ['objectToValues'],
    heading: 'objectToValues',
    holds: writes((object) =>
      columnValuesOf(object).every((value) => typeof value === 'function')
    ),
  },
  {
    code: invalidValue,
    message:
      /^an object where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs is not marked to expand, /,
    calls: ['format'],
    heading: 'stringifyObjects: true',
    holds: (shape, args) =>
      Boolean(args.stringifyObjects.build()) &&
      shape.written(args).some(isUnmarkedObject),
  },
  {
    code: invalidValue,
    message:
      /^a key of an object expanded into key = value pairs holds a list of zero or several values, /,
    calls: ['format', 'escape', 'map(escape)', 'objectToValues'],
    heading: 'A key holding a list',
    holds: (shape, args) =>
      expandedIn(shape.written(args)).some(
        (object) => !columnValuesOf(object).every(holdsOneValue)
      ),
  },
  {
    code: invalidValue,
    message:
      /^a list, a buffer, or a date where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs /,
    calls: ['format'],
    heading: 'A list, a buffer, or a date in a SET clause',
    holds: writes(
      (value) =>
        isListBufferOrDate(value) && !(isList(value) && holdsSql(value))
    ),
  },
  {
    code: invalidValue,
    message: /^an identifier has no name of its own, /,
    calls: ['format', 'escapeId'],
    heading: 'A value with no name of its own',
    holds: (shape, args) => {
      const written = shape.written(args);

      return [...written.flatMap(namesIn), ...mapKeysIn(written)].some(
        hasNoOwnName
      );
    },
  },
  {
    code: invalidValue,
    message: /^an identifier has no name of its own, /,
    calls: ['escape', 'map(escape)', 'objectToValues'],
    heading: 'A value with no name of its own',
    holds: (shape, args) => mapKeysIn(shape.written(args)).some(hasNoOwnName),
  },
  {
    code: invalidValue,
    message:
      /^a toSqlString method returned a value that cannot be written as SQL, /,
    calls: ['format', 'escape'],
    heading: 'A toSqlString result that is not SQL',
    holds: holdsTag(tag.sqlStringNotSql),
  },
];

const ownSqlMode = constant({});
const localTimezone = constant('local');

/**
 * Each output 2.0 changed on purpose, with the guide entry that documents it: the calls it applies to, and how it restates the 1.x call into one that writes what the entry says 2.0 writes.
 *
 * A call it applies to is judged against the restated call, so a change explains only what its entry says, and only for the calls it names.
 */
export const documentedChanges = [
  {
    heading: 'sqlMode',
    reason:
      'an inherited ansiQuotes no longer counts, so 2.0 reads the SQL mode as 1.x read one without it',
    applies: (_shape, args) => hasTag(args, tag.inheritedSqlMode),
    restate: ({ args, dialect }) => ({
      args: { ...args, sqlMode: ownSqlMode },
      dialect,
    }),
  },
  {
    heading: 'A function passed to map',
    reason:
      'escape passed straight to map read the list as the timezone and threw for a date, where the wrapped call writes it in local time',
    applies: (shape) => shape.name === 'map(escape)',
    restate: ({ args, dialect }) => ({
      args: { ...args, callback: mapCallbacks.withoutTimezone },
      dialect,
    }),
  },
  {
    heading: 'dateToString',
    reason:
      'with the timezone left out, escape writes local time, where dateToString threw a TypeError',
    applies: (shape, args) =>
      shape.name === 'dateToString' && args.timezone.build() === undefined,
    restate: ({ args, dialect }) => ({
      args: { ...args, timezone: localTimezone },
      dialect,
    }),
  },
  {
    heading: 'An object with a toSqlString method',
    reason:
      'expand marks an object with a toSqlString method like any other object, where 1.x threw a TypeError',
    applies: (_shape, args) => hasTag(args, tag.sqlStringMarked),
    restate: ({ args }) => ({ args, dialect: 'restated' }),
  },
  {
    heading: 'An object with a toSqlString method',
    reason:
      'a mark built by hand around an object with a toSqlString method is a mark wherever format and escape expand a mark, and they expand its object without the method',
    applies: (_shape, args) => hasTag(args, tag.handBuiltMark),
    restate: ({ args }) => ({ args, dialect: 'restated' }),
  },
];

export const findErrorEntry = (shape, args, error) =>
  explainedErrors.find(
    (row) =>
      row.code === error.code &&
      row.calls.includes(shape.name) &&
      row.message.test(error.message) &&
      row.holds(shape, args)
  );

export const findDocumentedChanges = (shape, args) =>
  documentedChanges.filter((change) => change.applies(shape, args));

/** Returns the headings that the tables above name but the guide no longer has. */
export const findMissingHeadings = async () => {
  const guide = await readFile(
    new URL('../../MIGRATION.md', import.meta.url),
    'utf8'
  );
  const headings = new Set(
    Array.from(guide.matchAll(heading), (match) => match[1])
  );
  const named = new Set([
    ...explainedErrors.map((row) => row.heading),
    ...documentedChanges.map((change) => change.heading),
  ]);

  return Array.from(named).filter((name) => !headings.has(name));
};
