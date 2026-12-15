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
// A */* or /*/, at which a server may end a comment that format reads on
const overlappingCommentDelimiter = /\*\/\*|\/\*\//;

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
 * The guide entry that explains each error 2.x throws where 1.x writes: its code, the start of its message, the 1.x calls the entry covers, and whether the call places a value the entry says 2.x refuses where 2.x writes it, as the entry names it.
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
    holds: (_shape, callArguments) =>
      overlappingCommentDelimiter.test(callArguments.sql.build()),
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
      row.holds(shape, callArguments)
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
