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
  toPositional,
} from '../../lib/index.mjs';
import { compilePlanCheck, createPlanTally } from '../plans.js';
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

/** Each format call the check makes also goes through a plan, which must write or throw what format does: the plain-object form reuses one plan for the same settings across consecutive calls on one query, and the createOptions form compiles one for each call. */
export const planTally = createPlanTally();
const helperForms =
  'escape with the settings the call passed in its options, as a plain object and through createOptions';
const qualifiedNames = { unsafe: { qualifiedNames: true } };
const preparedQualifiedNames = createOptions(qualifiedNames);

const isLeftOut = (setting) => setting === undefined || setting === null;

/** The names of the settings a 1.x call passes: the guide's examples leave out an option whose setting the call left out. */
const givenSettings = (callArguments) =>
  settingNames.filter(
    (name) =>
      Object.hasOwn(callArguments, name) &&
      callArguments[name].build() !== undefined
  );

/** The options the guide's examples build: each setting the 1.x call passed, then the unsafe uses. */
const optionsOf = (callArguments, unsafe) =>
  Object.fromEntries([
    ...givenSettings(callArguments).map((name) => [
      name,
      callArguments[name].build(),
    ]),
    ...(unsafe === undefined ? [] : [['unsafe', unsafe]]),
  ]);

const optionsSource = (callArguments, unsafe) => {
  const entries = [
    ...givenSettings(callArguments).map(
      (name) => `${name}: ${callArguments[name].source()}`
    ),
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

/** "Drivers": format expands an unmarked object as `false` in `stringifyObjects` asked, and keeps writing the SQL of `toSqlString` and splitting names on dots. */
const formatUnsafeUses = (stringifyObjects) => ({
  expandObjects: !stringifyObjects,
  toSqlString: true,
  qualifiedNames: true,
});

/** "escape with stringifyObjects left out" adds `expandObjects` to the options "Drivers" builds for escape. */
const escapeUnsafeUses = (stringifyObjects) =>
  isLeftOut(stringifyObjects)
    ? { expandObjects: true, toSqlString: true, qualifiedNames: true }
    : { toSqlString: true, qualifiedNames: true };

const settingsKey = (...settings) =>
  settings.map((setting) => setting.id).join(':');

const givenSettingsKey = (callArguments) =>
  settingsKey(
    ...settingNames
      .filter((name) => Object.hasOwn(callArguments, name))
      .map((name) => callArguments[name])
  );

const formatSettingsKey = ({ stringifyObjects, timezone, sqlMode }) =>
  settingsKey(stringifyObjects, timezone, sqlMode);

const preparedForFormat = createPreparedOptions();
const preparedForEscape = createPreparedOptions();
const preparedForEscapeId = createPreparedOptions();
const preparedForToPositional = createPreparedOptions();

/** The values argument 2.x receives in place of the one 1.x received. */
export const formatValuesOf = (callArguments) =>
  callArguments.values.build('drivers', callArguments.sqlMode.build());

const escapedValueOf = (callArguments) =>
  callArguments.value.build('drivers', callArguments.sqlMode.build());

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

const settingSources = (callArguments, names) =>
  names.map((name) => callArguments[name].source());

const helperV1 = (name, helper) => ({
  v1: ({ value, timezone, sqlMode }, dialect) =>
    helper(value.build(dialect), timezone.build(), sqlMode.build()),
  v1Source: (callArguments, dialect) =>
    callSource(name, [
      callArguments.value.source(dialect),
      ...settingSources(callArguments, ['timezone', 'sqlMode']),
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
      call: (callArguments) =>
        escape(
          translate(callArguments),
          ...optionsArgument(optionsOf(callArguments, unsafe))
        ),
      source: (callArguments) =>
        callSource('escape', [
          translateSource(callArguments),
          optionsArgumentSource(optionsSource(callArguments, unsafe)),
        ]),
    },
    {
      name: 'createOptions',
      call: (callArguments) =>
        escape(
          translate(callArguments),
          prepared(givenSettingsKey(callArguments), () =>
            optionsOf(callArguments, unsafe)
          )
        ),
      source: (callArguments) =>
        callSource('escape', [
          translateSource(callArguments),
          `createOptions(${optionsSource(callArguments, unsafe)})`,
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

const placedAlone = (callArguments) =>
  placeValues([driversValue(callArguments)]);

/**
 * Each 1.x call shape, with the 2.x calls the guide translates it to.
 *
 * Values, SQL texts, and settings pass through as they are: only the shape of the call changes. The 1.x call builds its values in the dialect it is given, `v1` unless a documented change restates them. `placed` tells where 2.x writes each value the call receives.
 */
export const shapes = {
  format: {
    name: 'format',
    translation:
      '"format" and "Drivers": the options Drivers builds, through createOptions with every setting of the connection, and as a plain object without the settings the call left out',
    same: sameText,
    placed: (callArguments) => {
      const values = formatValuesOf(callArguments);

      return Array.isArray(values)
        ? placeInFormat(
            callArguments.sql.build(),
            values,
            callArguments.sqlMode.build(),
            !callArguments.stringifyObjects.build()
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
    v1Source: (callArguments, dialect) =>
      callSource('format', [
        callArguments.sql.source(),
        callArguments.values.source(dialect),
        ...settingSources(callArguments, [
          'stringifyObjects',
          'timezone',
          'sqlMode',
        ]),
      ]),
    forms: [
      {
        name: 'createOptions',
        call: (callArguments) => {
          const sql = callArguments.sql.build();
          const values = formatValuesOf(callArguments);

          return compilePlanCheck(
            planTally,
            sql,
            preparedForFormat(formatSettingsKey(callArguments), () =>
              driverOptionsOf(
                callArguments,
                formatUnsafeUses(callArguments.stringifyObjects.build())
              )
            )
          )(values);
        },
        source: (callArguments) =>
          callSource('format', [
            callArguments.sql.source(),
            callArguments.values.source('drivers'),
            `createOptions(${driverOptionsSource(callArguments, formatUnsafeUses(callArguments.stringifyObjects.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (callArguments) => {
          const sql = callArguments.sql.build();
          const values = formatValuesOf(callArguments);

          return compilePlanCheck(
            planTally,
            sql,
            optionsOf(
              callArguments,
              formatUnsafeUses(callArguments.stringifyObjects.build())
            ),
            `plain object ${formatSettingsKey(callArguments)}`
          )(values);
        },
        source: (callArguments) =>
          callSource('format', [
            callArguments.sql.source(),
            callArguments.values.source('drivers'),
            optionsSource(
              callArguments,
              formatUnsafeUses(callArguments.stringifyObjects.build())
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
    placed: (callArguments) =>
      placeValues(
        [escapedValueOf(callArguments)],
        isLeftOut(callArguments.stringifyObjects.build())
      ),
    v1: ({ value, stringifyObjects, timezone, sqlMode }, dialect) =>
      escapeV1(
        value.build(dialect),
        stringifyObjects.build(),
        timezone.build(),
        sqlMode.build()
      ),
    v1Source: (callArguments, dialect) =>
      callSource('escape', [
        callArguments.value.source(dialect),
        ...settingSources(callArguments, [
          'stringifyObjects',
          'timezone',
          'sqlMode',
        ]),
      ]),
    forms: [
      {
        name: 'createOptions',
        call: (callArguments) =>
          escape(
            escapedValueOf(callArguments),
            preparedForEscape(
              settingsKey(
                callArguments.stringifyObjects,
                callArguments.timezone,
                callArguments.sqlMode
              ),
              () =>
                driverOptionsOf(
                  callArguments,
                  escapeUnsafeUses(callArguments.stringifyObjects.build())
                )
            )
          ),
        source: (callArguments) =>
          callSource('escape', [
            callArguments.value.source('drivers'),
            `createOptions(${driverOptionsSource(callArguments, escapeUnsafeUses(callArguments.stringifyObjects.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (callArguments) =>
          escape(
            escapedValueOf(callArguments),
            optionsOf(
              callArguments,
              escapeUnsafeUses(callArguments.stringifyObjects.build())
            )
          ),
        source: (callArguments) =>
          callSource('escape', [
            callArguments.value.source('drivers'),
            optionsSource(
              callArguments,
              escapeUnsafeUses(callArguments.stringifyObjects.build())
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
    placed: (callArguments) => placeNames([driversValue(callArguments)]),
    v1: ({ value, forbidQualified }, dialect) =>
      escapeIdV1(value.build(dialect), forbidQualified.build()),
    v1Source: (callArguments, dialect) =>
      callSource('escapeId', [
        callArguments.value.source(dialect),
        callArguments.forbidQualified.source(),
      ]),
    forms: [
      {
        name: 'createOptions',
        call: (callArguments) =>
          escapeId(
            driversValue(callArguments),
            preparedForEscapeId(
              settingsKey(callArguments.forbidQualified),
              () => escapeIdOptionsOf(callArguments.forbidQualified.build())
            )
          ),
        source: (callArguments) =>
          callSource('escapeId', [
            driversValueSource(callArguments),
            `createOptions(${sourceOf(escapeIdOptionsOf(callArguments.forbidQualified.build()))})`,
          ]),
      },
      {
        name: 'plain object',
        call: (callArguments) =>
          callArguments.forbidQualified.build()
            ? escapeId(driversValue(callArguments))
            : escapeId(driversValue(callArguments), qualifiedNames),
        source: (callArguments) =>
          callSource('escapeId', [
            driversValueSource(callArguments),
            callArguments.forbidQualified.build()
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
    v1Source: (callArguments) =>
      callSource('toPositional', [
        callArguments.sql.source(),
        callArguments.values.source(),
        callArguments.sqlMode.source(),
      ]),
    forms: [
      {
        name: 'plain object',
        call: (callArguments) =>
          toPositional(
            callArguments.sql.build(),
            callArguments.values.build(),
            ...optionsArgument(optionsOf(callArguments))
          ),
        source: (callArguments) =>
          callSource('toPositional', [
            callArguments.sql.source(),
            callArguments.values.source(),
            optionsArgumentSource(optionsSource(callArguments)),
          ]),
      },
      {
        name: 'createOptions',
        call: (callArguments) =>
          toPositional(
            callArguments.sql.build(),
            callArguments.values.build(),
            preparedForToPositional(givenSettingsKey(callArguments), () =>
              optionsOf(callArguments)
            )
          ),
        source: (callArguments) =>
          callSource('toPositional', [
            callArguments.sql.source(),
            callArguments.values.source(),
            `createOptions(${optionsSource(callArguments)})`,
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
    placed: (callArguments) => placeValues([helperValue(callArguments)]),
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
    placed: (callArguments) => placeExpanded(helperValue(callArguments)),
    ...helperV1('objectToValues', objectToValues),
    forms: escapeReplacing(
      (callArguments) =>
        expand(helperValue(callArguments), { unsafe: { allColumns: true } }),
      (callArguments) =>
        `expand(${helperValueSource(callArguments)}, { unsafe: { allColumns: true } })`,
      { qualifiedNames: true }
    ),
  },
};
