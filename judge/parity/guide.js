import { readFile } from 'node:fs/promises';
import { mapCallbacks } from './calls.js';
import { constant, tag } from './values.js';

const invalidArgument = 'ERR_SQL_ESCAPER_INVALID_ARGUMENT';
const invalidValue = 'ERR_SQL_ESCAPER_INVALID_VALUE';
const heading = /^#{1,6} (.+)$/gm;

const takingSettings = [
  'format',
  'escape',
  'arrayToList',
  'dateToString',
  'temporalToString',
  'objectToValues',
];

/**
 * The guide entry that explains each error 2.0 throws where 1.10.3 writes: its code, the start of its message, the 1.x calls the entry covers, and, where the entry explains the error for some values only, the values a call must hold.
 *
 * An error that matches no row is unexplained.
 */
export const explainedErrors = [
  {
    code: invalidArgument,
    message: /^argument sql must be a string$/,
    calls: ['format', 'toPositional'],
    heading: 'Query',
    requires: tag.queryNotString,
  },
  {
    code: invalidArgument,
    message:
      /^argument values must be an array, or undefined for no values, received (?:null|object|string|number|bigint|boolean|symbol|function)$/,
    calls: ['format'],
    heading: 'Values',
  },
  {
    code: invalidArgument,
    message: /^timezone must be /,
    calls: takingSettings,
    heading: 'timezone',
    requires: tag.refusedTimezone,
  },
  {
    code: invalidArgument,
    message: /^sqlMode\b/,
    calls: [...takingSettings, 'toPositional'],
    heading: 'sqlMode',
    requires: tag.refusedSqlMode,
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
    requires: tag.markWithoutColumns,
  },
  {
    code: invalidValue,
    message: /^a value is the number (?:NaN|Infinity|-Infinity), /,
    calls: ['format', 'escape', 'map(escape)', 'arrayToList', 'objectToValues'],
    heading: 'NaN and Infinity',
  },
  {
    code: invalidValue,
    message:
      /^an object expanded into key = value pairs has no column to set: /,
    calls: ['objectToValues'],
    heading: 'objectToValues',
  },
  {
    code: invalidValue,
    message:
      /^an object where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs is not marked to expand, /,
    calls: ['format'],
    heading: 'stringifyObjects: true',
  },
  {
    code: invalidValue,
    message:
      /^a key of an object expanded into key = value pairs holds a list of zero or several values, /,
    calls: ['format', 'escape', 'map(escape)', 'arrayToList', 'objectToValues'],
    heading: 'A key holding a list',
  },
  {
    code: invalidValue,
    message:
      /^a list, a buffer, or a date where a SET or ON DUPLICATE KEY UPDATE clause expects key = value pairs /,
    calls: ['format'],
    heading: 'A list, a buffer, or a date in a SET clause',
  },
  {
    code: invalidValue,
    message: /^a value is an object with no toString method /,
    calls: ['format', 'escape', 'map(escape)', 'arrayToList', 'objectToValues'],
    heading: 'An object with no toString method',
  },
  {
    code: invalidValue,
    message: /^an identifier has no name of its own, /,
    calls: ['format', 'escape', 'map(escape)', 'escapeId', 'objectToValues'],
    heading: 'A value with no name of its own',
  },
  {
    code: invalidValue,
    message:
      /^a toSqlString method returned a value that cannot be written as SQL, /,
    calls: ['format', 'escape'],
    heading: 'A toSqlString result that is not SQL',
    requires: tag.sqlStringNotSql,
  },
];

const tagsOf = (args) =>
  Object.values(args).reduce((tags, item) => tags | item.tags, tag.none);

const hasTag = (args, wanted) => (tagsOf(args) & wanted) !== 0;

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

const holdsTheValuesOf = (row, tags) => {
  const requires = row.requires ?? tag.none;

  return (tags & requires) === requires;
};

export const findErrorEntry = (shape, args, error) => {
  const tags = tagsOf(args);

  return explainedErrors.find(
    (row) =>
      row.code === error.code &&
      row.calls.includes(shape.name) &&
      row.message.test(error.message) &&
      holdsTheValuesOf(row, tags)
  );
};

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
