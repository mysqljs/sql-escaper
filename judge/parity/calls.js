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
import {
  nothingPlaced,
  placeExpanded,
  placeInFormat,
  placeNames,
  placeValues,
} from './placement.js';
import { callSource, sourceOf } from './source.js';
import { constant } from './values.js';

const settingNames = ['timezone', 'sqlMode'];
const helperForms =
  'escape with the settings the call passed in its options, as a plain object and through createOptions';
const qualifiedNames = { unsafe: { qualifiedNames: true } };
const preparedQualifiedNames = createOptions(qualifiedNames);

const isLeftOut = (setting) => setting === undefined || setting === null;

/** The names of the settings a 1.x call passes: the guide's examples leave out an option whose setting the call left out. */
const givenSettings = (args) =>
  settingNames.filter(
    (name) => Object.hasOwn(args, name) && args[name].build() !== undefined
  );

/** The options the guide's examples build: each setting the 1.x call passed, then the unsafe uses. */
const optionsOf = (args, unsafe) =>
  Object.fromEntries([
    ...givenSettings(args).map((name) => [name, args[name].build()]),
    ...(unsafe === undefined ? [] : [['unsafe', unsafe]]),
  ]);

const optionsSource = (args, unsafe) => {
  const entries = [
    ...givenSettings(args).map((name) => `${name}: ${args[name].source()}`),
    ...(unsafe === undefined ? [] : [`unsafe: ${sourceOf(unsafe)}`]),
  ];

  return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`;
};

/** A call passes no options when it has none to give, as the guide's examples of bufferToString and toPositional do. */
const optionsArgument = (options) =>
  Object.keys(options).length === 0 ? [] : [options];

const optionsArgumentSource = (source) =>
  source === '{}' ? 'undefined' : source;

/** The options "Drivers" builds from the settings of a connection, each one given even when it is undefined. */
const driverOptionsOf = ({ timezone, sqlMode }, unsafe) => ({
  timezone: timezone.build(),
  sqlMode: sqlMode.build(),
  unsafe,
});

const driverOptionsSource = ({ timezone, sqlMode }, unsafe) =>
  `{ timezone: ${timezone.source()}, sqlMode: ${sqlMode.source()}, unsafe: ${sourceOf(unsafe)} }`;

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

const givenSettingsKey = (args) =>
  settingsKey(
    ...settingNames
      .filter((name) => Object.hasOwn(args, name))
      .map((name) => args[name])
  );

const preparedForFormat = createPreparedOptions();
const preparedForEscape = createPreparedOptions();
const preparedForEscapeId = createPreparedOptions();
const preparedForToPositional = createPreparedOptions();

/** The values argument 2.0 receives in place of the one 1.x received. */
export const formatValuesOf = (args) =>
  args.values.build('drivers', args.sqlMode.build());

const escapedValueOf = (args) =>
  args.value.build('drivers', args.sqlMode.build());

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

/** The escape calls that replace a helper, with the settings the helper received in its options, as each "Helpers" entry shows: as a plain object, and through `createOptions`. */
const escapeReplacing = (translate, translateSource, unsafe) => {
  const prepared = createPreparedOptions();

  return [
    {
      name: 'plain object',
      call: (args) =>
        escape(translate(args), ...optionsArgument(optionsOf(args, unsafe))),
      source: (args) =>
        callSource('escape', [
          translateSource(args),
          optionsArgumentSource(optionsSource(args, unsafe)),
        ]),
    },
    {
      name: 'createOptions',
      call: (args) =>
        escape(
          translate(args),
          prepared(givenSettingsKey(args), () => optionsOf(args, unsafe))
        ),
      source: (args) =>
        callSource('escape', [
          translateSource(args),
          `createOptions(${optionsSource(args, unsafe)})`,
        ]),
    },
  ];
};

const helperValue = ({ value, sqlMode }) =>
  value.build('wrapped', sqlMode.build());

const helperValueSource = ({ value, sqlMode }) =>
  value.source('wrapped', sqlMode.source());

const driversValue = ({ value }) => value.build('drivers');

const driversValueSource = ({ value }) => value.source('drivers');

const placedAlone = (args) => placeValues([driversValue(args)]);

/**
 * Each 1.x call shape, with the 2.0 calls the guide translates it to.
 *
 * Values, SQL texts, and settings pass through as they are: only the shape of the call changes. The 1.x call builds its values in the dialect it is given, `v1` unless a documented change restates them. `placed` tells where 2.0 writes each value the call receives.
 */
export const shapes = {
  format: {
    name: 'format',
    translation:
      '"format" and "Drivers": the options Drivers builds, through createOptions with every setting of the connection, and as a plain object without the settings the call left out',
    same: sameText,
    placed: (args) => {
      const values = formatValuesOf(args);

      return Array.isArray(values)
        ? placeInFormat(
            args.sql.build(),
            values,
            args.sqlMode.build(),
            !args.stringifyObjects.build()
          )
        : nothingPlaced;
    },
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
              () =>
                driverOptionsOf(
                  args,
                  formatUnsafeUses(args.stringifyObjects.build())
                )
            )
          ),
        source: (args) =>
          callSource('format', [
            args.sql.source(),
            args.values.source('drivers'),
            `createOptions(${driverOptionsSource(args, formatUnsafeUses(args.stringifyObjects.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (args) =>
          format(
            args.sql.build(),
            formatValuesOf(args),
            optionsOf(args, formatUnsafeUses(args.stringifyObjects.build()))
          ),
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
      '"escape" and "Drivers", with expandObjects when "escape with stringifyObjects left out" asks for it: the options Drivers builds, through createOptions with every setting of the connection, and as a plain object without the settings the call left out',
    same: sameText,
    placed: (args) =>
      placeValues(
        [escapedValueOf(args)],
        isLeftOut(args.stringifyObjects.build())
      ),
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
              () =>
                driverOptionsOf(
                  args,
                  escapeUnsafeUses(args.stringifyObjects.build())
                )
            )
          ),
        source: (args) =>
          callSource('escape', [
            args.value.source('drivers'),
            `createOptions(${driverOptionsSource(args, escapeUnsafeUses(args.stringifyObjects.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (args) =>
          escape(
            escapedValueOf(args),
            optionsOf(args, escapeUnsafeUses(args.stringifyObjects.build()))
          ),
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
    placed: (args) => placeNames([driversValue(args)]),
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
            driversValue(args),
            preparedForEscapeId(settingsKey(args.forbidQualified), () =>
              escapeIdOptionsOf(args.forbidQualified.build())
            )
          ),
        source: (args) =>
          callSource('escapeId', [
            driversValueSource(args),
            `createOptions(${sourceOf(escapeIdOptionsOf(args.forbidQualified.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (args) =>
          args.forbidQualified.build()
            ? escapeId(driversValue(args))
            : escapeId(driversValue(args), qualifiedNames),
        source: (args) =>
          callSource('escapeId', [
            driversValueSource(args),
            args.forbidQualified.build()
              ? 'undefined'
              : sourceOf(qualifiedNames),
          ]),
      },
    ],
  },
  toPositional: {
    name: 'toPositional',
    translation:
      '"toPositional": the SQL mode moves inside sqlMode, as a plain object and through createOptions, and no options for it left out',
    same: samePositional,
    placed: () => nothingPlaced,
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
        call: (args) =>
          toPositional(
            args.sql.build(),
            args.values.build(),
            ...optionsArgument(optionsOf(args))
          ),
        source: (args) =>
          callSource('toPositional', [
            args.sql.source(),
            args.values.source(),
            optionsArgumentSource(optionsSource(args)),
          ]),
      },
      {
        name: 'createOptions',
        call: (args) =>
          toPositional(
            args.sql.build(),
            args.values.build(),
            preparedForToPositional(givenSettingsKey(args), () =>
              optionsOf(args)
            )
          ),
        source: (args) =>
          callSource('toPositional', [
            args.sql.source(),
            args.values.source(),
            `createOptions(${optionsSource(args)})`,
          ]),
      },
    ],
  },
  escapeInMap: {
    name: 'map(escape)',
    translation:
      '"A function passed to map": each call wrapped, with qualifiedNames as "Keys of an object marked with expand" says, as a plain object and through createOptions, and the SQL of each toSqlString method wrapped as "An object with a toSqlString method" says',
    same: sameTexts,
    placed: ({ value }) => placeValues(value.build('wrapped')),
    v1: ({ value, callback }, dialect) =>
      value.build(dialect).map(callback.build()),
    v1Source: ({ value, callback }, dialect) =>
      `${value.source(dialect)}.map(${callback.source()})`,
    forms: [
      {
        name: 'plain object',
        call: ({ value }) =>
          value.build('wrapped').map((item) => escape(item, qualifiedNames)),
        source: ({ value }) =>
          `${value.source('wrapped')}.map((value) => escape(value, ${sourceOf(qualifiedNames)}))`,
      },
      {
        name: 'createOptions',
        call: ({ value }) =>
          value
            .build('wrapped')
            .map((item) => escape(item, preparedQualifiedNames)),
        source: ({ value }) =>
          `${value.source('wrapped')}.map((value) => escape(value, createOptions(${sourceOf(qualifiedNames)})))`,
      },
    ],
  },
  arrayToList: {
    name: 'arrayToList',
    translation: `"arrayToList": ${helperForms}, with the SQL of each toSqlString method wrapped as "An object with a toSqlString method" says`,
    same: sameText,
    placed: (args) => placeValues([helperValue(args)]),
    ...helperV1('arrayToList', arrayToList),
    forms: escapeReplacing(helperValue, helperValueSource),
  },
  bufferToString: {
    name: 'bufferToString',
    translation: `"bufferToString": ${helperForms}`,
    same: sameText,
    placed: placedAlone,
    v1: ({ value }, dialect) => bufferToString(value.build(dialect)),
    v1Source: ({ value }, dialect) =>
      callSource('bufferToString', [value.source(dialect)]),
    forms: escapeReplacing(driversValue, driversValueSource),
  },
  dateToString: {
    name: 'dateToString',
    translation: `"dateToString": ${helperForms}`,
    same: sameText,
    placed: placedAlone,
    ...helperV1('dateToString', dateToString),
    forms: escapeReplacing(driversValue, driversValueSource),
  },
  temporalToString: {
    name: 'temporalToString',
    translation: `"temporalToString": ${helperForms}`,
    same: sameText,
    placed: placedAlone,
    ...helperV1('temporalToString', temporalToString),
    forms: escapeReplacing(driversValue, driversValueSource),
  },
  objectToValues: {
    name: 'objectToValues',
    translation: `"objectToValues": ${helperForms}, keeping every own key, with qualifiedNames as "objectToValues with a dotted key" says, and the SQL of each toSqlString method wrapped as "An object with a toSqlString method" says`,
    same: sameText,
    placed: (args) => placeExpanded(helperValue(args)),
    ...helperV1('objectToValues', objectToValues),
    forms: escapeReplacing(
      (args) => expand(helperValue(args), { unsafe: { allColumns: true } }),
      (args) =>
        `expand(${helperValueSource(args)}, { unsafe: { allColumns: true } })`,
      { qualifiedNames: true }
    ),
  },
};
