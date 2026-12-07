import {
  arrayToList,
  bufferToString,
  dateToString,
  escapeId as escapeIdV1,
  escape as escapeV1,
  format as formatV1,
  objectToValues,
  temporalToString,
  toPositional as toPositionalV1,
} from 'sql-escaper-v1';
import {
  createOptions,
  escape,
  escapeId,
  expand,
  format,
  toPositional,
} from '../../lib/index.mjs';
import { callSource, sourceOf } from './source.js';
import { constant } from './values.js';

const isLeftOut = (setting) => setting === undefined || setting === null;

const unsafeSource = (unsafe) => sourceOf(unsafe);

const optionsSource = ({ timezone, sqlMode }, unsafe) =>
  `{ timezone: ${timezone.source()}, sqlMode: ${sqlMode.source()}${unsafe === undefined ? '' : `, unsafe: ${unsafeSource(unsafe)}`} }`;

const optionsOf = ({ timezone, sqlMode }, unsafe) =>
  unsafe === undefined
    ? { timezone: timezone.build(), sqlMode: sqlMode.build() }
    : { timezone: timezone.build(), sqlMode: sqlMode.build(), unsafe };

/** Reads the options of each combination of settings once, as a driver does for each connection. */
const createPreparedOptions = () => {
  const prepared = new Map();

  return (key, create) => {
    let entry = prepared.get(key);

    if (entry === undefined) {
      try {
        entry = { options: createOptions(create()), error: undefined };
      } catch (error) {
        entry = { options: undefined, error };
      }

      prepared.set(key, entry);
    }

    if (entry.options === undefined) throw entry.error;

    return entry.options;
  };
};

// "Drivers": format expands an unmarked object as false in stringifyObjects asked, and keeps writing the SQL of toSqlString and splitting names on dots.
const formatUnsafeUses = (stringifyObjects) => ({
  expandObjects: !stringifyObjects,
  toSqlString: true,
  qualifiedNames: true,
});

// "escape with stringifyObjects left out" adds expandObjects to the options "Drivers" builds for escape.
const escapeUnsafeUses = (stringifyObjects) =>
  isLeftOut(stringifyObjects)
    ? { expandObjects: true, toSqlString: true, qualifiedNames: true }
    : { toSqlString: true, qualifiedNames: true };

const settingsKey = (...settings) =>
  settings.map((setting) => setting.id).join(':');

const preparedForFormat = createPreparedOptions();
const preparedForEscape = createPreparedOptions();
const preparedForEscapeId = createPreparedOptions();

/** The values argument 2.0 receives in place of the one 1.x received. */
export const formatValuesOf = (args) =>
  args.values.build('drivers', args.sqlMode.build());

const escapedValueOf = (args) =>
  args.value.build('drivers', args.sqlMode.build());

const formatOptionsOf = (args) =>
  optionsOf(args, formatUnsafeUses(args.stringifyObjects.build()));

const escapeOptionsOf = (args) =>
  optionsOf(args, escapeUnsafeUses(args.stringifyObjects.build()));

const qualifiedNames = { unsafe: { qualifiedNames: true } };

const escapeIdOptionsOf = (forbidQualified) =>
  forbidQualified ? {} : qualifiedNames;

const sameText = (left, right) => left === right;

const sameTexts = (left, right) =>
  left.length === right.length &&
  left.every((text, index) => text === right[index]);

const samePositional = (left, right) =>
  left.sql === right.sql &&
  left.values.length === right.values.length &&
  left.values.every((value, index) => Object.is(value, right.values[index]));

const settingSources = (args, names) =>
  names.map((name) => args[name].source());

const helperV1 = (name, helper) => ({
  v1: ({ value, timezone, sqlMode }, dialect) =>
    helper(value.build(dialect), timezone.build(), sqlMode.build()),
  v1Source: (args, dialect) =>
    callSource(name, [
      args.value.source(dialect),
      ...settingSources(args, ['timezone', 'sqlMode']),
    ]),
});

/** What `map` calls for each item of a list: 1.x `escape` passed straight to it, which reads the index as `stringifyObjects` and the list as the timezone, and the same call with the list left out, which "A function passed to map" says the wrapped call writes. */
export const mapCallbacks = {
  passed: constant(escapeV1, 'escape'),
  withoutTimezone: constant(
    (value, index) => escapeV1(value, index),
    '(value, index) => escape(value, index)'
  ),
};

/** The escape call that replaces a helper, with the timezone and the SQL mode in its options, as each "Helpers" entry shows. */
const escapeReplacing = (translate, translateSource, unsafe) => ({
  name: 'escape',
  call: (args) => escape(translate(args), optionsOf(args, unsafe)),
  source: (args) =>
    callSource('escape', [translateSource(args), optionsSource(args, unsafe)]),
});

const helperValue = ({ value, sqlMode }) =>
  value.build('wrapped', sqlMode.build());

const helperValueSource = ({ value, sqlMode }) =>
  value.source('wrapped', sqlMode.source());

const writtenInFormat = (args) => {
  const values = formatValuesOf(args);

  return Array.isArray(values) ? values : [];
};

const writtenAlone = ({ value }) => [value.build('drivers')];

/**
 * Each 1.x call shape, with the 2.0 calls the guide translates it to.
 *
 * Values, SQL texts, and settings pass through as they are: only the shape of the call changes. The 1.x call builds its values in the dialect it is given, `v1` unless a documented change restates them. `written` returns the values 2.0 writes at the top level of the call, as it receives them.
 */
export const shapes = {
  format: {
    name: 'format',
    translation: '"format" and "Drivers": the options Drivers builds',
    same: sameText,
    written: writtenInFormat,
    v1: ({ sql, values, stringifyObjects, timezone, sqlMode }, dialect) =>
      formatV1(
        sql.build(),
        values.build(dialect),
        stringifyObjects.build(),
        timezone.build(),
        sqlMode.build()
      ),
    v1Source: (args, dialect) =>
      callSource('format', [
        args.sql.source(),
        args.values.source(dialect),
        ...settingSources(args, ['stringifyObjects', 'timezone', 'sqlMode']),
      ]),
    forms: [
      {
        name: 'createOptions',
        call: (args) =>
          format(
            args.sql.build(),
            formatValuesOf(args),
            preparedForFormat(
              settingsKey(args.stringifyObjects, args.timezone, args.sqlMode),
              () => formatOptionsOf(args)
            )
          ),
        source: (args) =>
          callSource('format', [
            args.sql.source(),
            args.values.source('drivers'),
            `createOptions(${optionsSource(args, formatUnsafeUses(args.stringifyObjects.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (args) =>
          format(args.sql.build(), formatValuesOf(args), formatOptionsOf(args)),
        source: (args) =>
          callSource('format', [
            args.sql.source(),
            args.values.source('drivers'),
            optionsSource(
              args,
              formatUnsafeUses(args.stringifyObjects.build())
            ),
          ]),
      },
    ],
  },
  escape: {
    name: 'escape',
    translation:
      '"escape" and "Drivers", with expandObjects when "escape with stringifyObjects left out" asks for it',
    same: sameText,
    written: (args) => [escapedValueOf(args)],
    v1: ({ value, stringifyObjects, timezone, sqlMode }, dialect) =>
      escapeV1(
        value.build(dialect),
        stringifyObjects.build(),
        timezone.build(),
        sqlMode.build()
      ),
    v1Source: (args, dialect) =>
      callSource('escape', [
        args.value.source(dialect),
        ...settingSources(args, ['stringifyObjects', 'timezone', 'sqlMode']),
      ]),
    forms: [
      {
        name: 'createOptions',
        call: (args) =>
          escape(
            escapedValueOf(args),
            preparedForEscape(
              settingsKey(args.stringifyObjects, args.timezone, args.sqlMode),
              () => escapeOptionsOf(args)
            )
          ),
        source: (args) =>
          callSource('escape', [
            args.value.source('drivers'),
            `createOptions(${optionsSource(args, escapeUnsafeUses(args.stringifyObjects.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (args) => escape(escapedValueOf(args), escapeOptionsOf(args)),
        source: (args) =>
          callSource('escape', [
            args.value.source('drivers'),
            optionsSource(
              args,
              escapeUnsafeUses(args.stringifyObjects.build())
            ),
          ]),
      },
    ],
  },
  escapeId: {
    name: 'escapeId',
    translation:
      '"Names": qualifiedNames for forbidQualified left out or falsy, no options for it truthy',
    same: sameText,
    written: writtenAlone,
    v1: ({ value, forbidQualified }, dialect) =>
      escapeIdV1(value.build(dialect), forbidQualified.build()),
    v1Source: (args, dialect) =>
      callSource('escapeId', [
        args.value.source(dialect),
        args.forbidQualified.source(),
      ]),
    forms: [
      {
        name: 'createOptions',
        call: (args) =>
          escapeId(
            args.value.build('drivers'),
            preparedForEscapeId(settingsKey(args.forbidQualified), () =>
              escapeIdOptionsOf(args.forbidQualified.build())
            )
          ),
        source: (args) =>
          callSource('escapeId', [
            args.value.source('drivers'),
            `createOptions(${sourceOf(escapeIdOptionsOf(args.forbidQualified.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (args) =>
          args.forbidQualified.build()
            ? escapeId(args.value.build('drivers'))
            : escapeId(args.value.build('drivers'), qualifiedNames),
        source: (args) =>
          callSource('escapeId', [
            args.value.source('drivers'),
            args.forbidQualified.build()
              ? 'undefined'
              : sourceOf(qualifiedNames),
          ]),
      },
    ],
  },
  toPositional: {
    name: 'toPositional',
    translation: '"toPositional": the SQL mode moves inside sqlMode',
    same: samePositional,
    written: () => [],
    v1: ({ sql, values, sqlMode }) =>
      toPositionalV1(sql.build(), values.build(), sqlMode.build()),
    v1Source: (args) =>
      callSource('toPositional', [
        args.sql.source(),
        args.values.source(),
        args.sqlMode.source(),
      ]),
    forms: [
      {
        name: 'plain object',
        call: ({ sql, values, sqlMode }) =>
          sqlMode.build() === undefined
            ? toPositional(sql.build(), values.build())
            : toPositional(sql.build(), values.build(), {
                sqlMode: sqlMode.build(),
              }),
        source: ({ sql, values, sqlMode }) =>
          callSource('toPositional', [
            sql.source(),
            values.source(),
            sqlMode.build() === undefined
              ? 'undefined'
              : `{ sqlMode: ${sqlMode.source()} }`,
          ]),
      },
    ],
  },
  escapeInMap: {
    name: 'map(escape)',
    translation:
      '"A function passed to map": each call wrapped, with qualifiedNames as "Keys of an object marked with expand" says, and the SQL of each toSqlString method wrapped as "An object with a toSqlString method" says',
    same: sameTexts,
    written: ({ value }) => value.build('wrapped'),
    v1: ({ value, callback }, dialect) =>
      value.build(dialect).map(callback.build()),
    v1Source: ({ value, callback }, dialect) =>
      `${value.source(dialect)}.map(${callback.source()})`,
    forms: [
      {
        name: 'a wrapped call',
        call: ({ value }) =>
          value.build('wrapped').map((item) => escape(item, qualifiedNames)),
        source: ({ value }) =>
          `${value.source('wrapped')}.map((value) => escape(value, ${sourceOf(qualifiedNames)}))`,
      },
    ],
  },
  arrayToList: {
    name: 'arrayToList',
    translation:
      '"arrayToList", with the SQL of each toSqlString method wrapped as "An object with a toSqlString method" says',
    same: sameText,
    written: (args) => [helperValue(args)],
    ...helperV1('arrayToList', arrayToList),
    forms: [escapeReplacing(helperValue, helperValueSource)],
  },
  bufferToString: {
    name: 'bufferToString',
    translation: '"bufferToString"',
    same: sameText,
    written: writtenAlone,
    v1: ({ value }, dialect) => bufferToString(value.build(dialect)),
    v1Source: ({ value }, dialect) =>
      callSource('bufferToString', [value.source(dialect)]),
    forms: [
      {
        name: 'escape',
        call: ({ value }) => escape(value.build('drivers')),
        source: ({ value }) => callSource('escape', [value.source('drivers')]),
      },
    ],
  },
  dateToString: {
    name: 'dateToString',
    translation: '"dateToString"',
    same: sameText,
    written: writtenAlone,
    ...helperV1('dateToString', dateToString),
    forms: [
      escapeReplacing(
        ({ value }) => value.build('drivers'),
        ({ value }) => value.source('drivers')
      ),
    ],
  },
  temporalToString: {
    name: 'temporalToString',
    translation: '"temporalToString"',
    same: sameText,
    written: writtenAlone,
    ...helperV1('temporalToString', temporalToString),
    forms: [
      escapeReplacing(
        ({ value }) => value.build('drivers'),
        ({ value }) => value.source('drivers')
      ),
    ],
  },
  objectToValues: {
    name: 'objectToValues',
    translation:
      '"objectToValues" keeping every own key, with qualifiedNames as "objectToValues with a dotted key" says, and the SQL of each toSqlString method wrapped as "An object with a toSqlString method" says',
    same: sameText,
    written: (args) => [helperValue(args)],
    ...helperV1('objectToValues', objectToValues),
    forms: [
      escapeReplacing(
        (args) => expand(helperValue(args), { unsafe: { allColumns: true } }),
        (args) =>
          `expand(${helperValueSource(args)}, { unsafe: { allColumns: true } })`,
        { qualifiedNames: true }
      ),
    ],
  },
};
