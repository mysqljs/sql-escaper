import { cases, toPositionalCases } from '../../benchmark/cases.js';
import { createTextGenerator } from '../generator.js';
import { createRandom } from '../random.js';
import { mapCallbacks, shapes } from './calls.js';
import {
  commonValues,
  convertedValues,
  everyValue,
  helperArguments,
  helperValues,
  identifiers,
  longStrings,
  markLookalikes,
  positionalValues,
  settings,
} from './pools.js';
import { sourceOf } from './source.js';
import { namedQueries, queries } from './texts.js';
import { constant, listOf, objectOf, tag, withTags } from './values.js';

const { timezones, sqlModes } = settings;
const [stringifyObjectsLeftOut] = settings.stringifyObjects;
const [timezoneLeftOut] = timezones.accepted;
const [sqlModeLeftOut] = sqlModes.accepted;

/** Each setting 2.x refuses, given alone: a timezone with the SQL mode left out, or a SQL mode with the timezone left out. */
const refusedSettings = [
  ...timezones.refused.map((timezone) => ({
    timezone,
    sqlMode: sqlModeLeftOut,
  })),
  ...sqlModes.refused.map((sqlMode) => ({
    timezone: timezoneLeftOut,
    sqlMode,
  })),
];
const placeholder = /\?/g;
const judgeOpeners = ['/*M!!50000', '/*M!!999999', '/*!!!50000', '/*!!5000'];
const columnNames = ['id', 'name', 'a.b', 'a->b', 'a.b->c', 'tick`', '', 'n'];
const selectOneValue = constant('SELECT ?');

const forEachCombination = (lists, visit, chosen = []) => {
  if (chosen.length === lists.length) {
    visit(chosen);

    return;
  }

  for (const item of lists[chosen.length])
    forEachCombination(lists, visit, [...chosen, item]);
};

const createPicker = (seed) => {
  const { random, pick, chance } = createRandom(seed);

  const pickValue = () => pick(chance(80) ? commonValues : everyValue);
  const pickTimezoneAndSqlMode = () =>
    chance(5)
      ? pick(refusedSettings)
      : {
          timezone: pick(timezones.accepted),
          sqlMode: pick(sqlModes.accepted),
        };

  return {
    random,
    pick,
    chance,
    pickValue,
    pickValues: (count) => listOf(Array.from({ length: count }, pickValue)),
    pickTimezoneAndSqlMode,
    pickSettings: () => ({
      stringifyObjects: pick(settings.stringifyObjects),
      ...pickTimezoneAndSqlMode(),
    }),
  };
};

const placeholdersIn = (sql) => sql.match(placeholder)?.length ?? 0;

const formatGeneratedQueries = (seed, total, noBackslashEscapes, openers) => ({
  title: `format on the judge's generated queries, seed ${seed}${noBackslashEscapes ? ' written for noBackslashEscapes' : ''}${openers.length > 0 ? ' with more reversed comments' : ''}`,
  shape: shapes.format,
  run: (visit) => {
    const nextText = createTextGenerator(seed, noBackslashEscapes, openers);
    const picker = createPicker(seed);

    for (let round = 0; round < total; round++) {
      const sql = nextText();

      visit({
        sql: constant(sql),
        values: picker.pickValues(picker.random() % (placeholdersIn(sql) + 2)),
        ...picker.pickSettings(),
      });
    }
  },
});

const formatWrittenQueries = (seed, rounds) => ({
  title: `format on queries written by hand, seed ${seed}`,
  shape: shapes.format,
  run: (visit) => {
    const picker = createPicker(seed);

    for (let round = 0; round < rounds; round++)
      for (const sql of queries)
        visit({
          sql: constant(sql),
          values: picker.pickValues(
            picker.random() % (placeholdersIn(sql) + 2)
          ),
          ...picker.pickSettings(),
        });
  },
});

const formatOtherShapes = (seed, rounds) => ({
  title: `format with values that are not an array and queries that are not a string, seed ${seed}`,
  shape: shapes.format,
  run: (visit) => {
    const picker = createPicker(seed);
    const valueShapes = [
      () => constant(undefined),
      () => constant(null),
      () => listOf([]),
      () => picker.pickValue(),
    ];

    for (let round = 0; round < rounds; round++)
      for (const sql of queries) {
        visit({
          sql: constant(sql),
          values: picker.pick(valueShapes)(),
          ...picker.pickSettings(),
        });
        visit({
          sql: withTags(
            constant(new Object(sql), `new String(${JSON.stringify(sql)})`),
            tag.queryNotString
          ),
          values: picker.pick(valueShapes)(),
          ...picker.pickSettings(),
        });
      }

    for (const sql of [42, undefined, null, ['SELECT ?']])
      for (const values of [constant(undefined), listOf([constant(1)])])
        visit({
          sql: withTags(constant(sql), tag.queryNotString),
          values,
          ...picker.pickSettings(),
        });
  },
});

/** Visits each combination of the settings 2.x reads, then each setting it refuses, alone, with every stringifyObjects. */
const forEachSetting = (visit, withStringifyObjects) => {
  const stringifyChoices = withStringifyObjects
    ? settings.stringifyObjects
    : [undefined];

  forEachCombination(
    [stringifyChoices, timezones.accepted, sqlModes.accepted],
    ([stringifyObjects, timezone, sqlMode]) =>
      visit(stringifyObjects, timezone, sqlMode)
  );
  forEachCombination(
    [stringifyChoices, refusedSettings],
    ([stringifyObjects, { timezone, sqlMode }]) =>
      visit(stringifyObjects, timezone, sqlMode)
  );
};

const formatBenchmarkQueries = {
  title: "format on the benchmark's realistic queries, with every setting",
  shape: shapes.format,
  run: (visit) => {
    for (const { label, sql, values } of cases) {
      const query = constant(sql, `/* ${label} */ ${JSON.stringify(sql)}`);
      const queryValues = constant(
        values,
        `/* the values of ${label} */ ${sourceOf(values)}`
      );

      forEachSetting(
        (stringifyObjects, timezone, sqlMode) =>
          visit({
            sql: query,
            values: queryValues,
            stringifyObjects,
            timezone,
            sqlMode,
          }),
        true
      );
    }
  },
};

/** Queries that place their first value as a value, where a SET clause expects `key = value` pairs, and as a name, and their second as a value. */
const lookalikeQueries = [
  'SELECT ?, ?',
  'UPDATE t SET ? WHERE id = ?',
  'SELECT ?? FROM t WHERE id = ?',
].map((sql) => constant(sql));

/** Each object that looks like a mark, before a value written as it is and before a number 2.x refuses, whose guide entry reads where the object lands too. */
const formatMarkLookalikes = {
  title:
    'format on objects that carry the symbol of a mark without being one, with every setting',
  shape: shapes.format,
  run: (visit) =>
    forEachCombination(
      [lookalikeQueries, markLookalikes, [constant(1), constant(Number.NaN)]],
      ([sql, lookalike, next]) => {
        const values = listOf([lookalike, next]);

        forEachSetting(
          (stringifyObjects, timezone, sqlMode) =>
            visit({
              sql,
              values,
              stringifyObjects,
              timezone,
              sqlMode,
            }),
          true
        );
      }
    ),
};

/** Queries that place their value as a value, where a SET clause expects `key = value` pairs, and as the whole value of a column. */
const oneValueQueries = [
  selectOneValue,
  constant('UPDATE t SET ? WHERE id = 1'),
  constant('UPDATE t SET data = ? WHERE id = 1'),
];

const formatConvertedValues = {
  title:
    'format on buffers, byte arrays, and Temporal values with members of their own, and on values that pass for bytes, alone and in a list, with every setting',
  shape: shapes.format,
  run: (visit) =>
    forEachCombination(
      [
        oneValueQueries,
        convertedValues.flatMap((item) => [item, listOf([item])]),
      ],
      ([sql, value]) => {
        const values = listOf([value]);

        forEachSetting(
          (stringifyObjects, timezone, sqlMode) =>
            visit({
              sql,
              values,
              stringifyObjects,
              timezone,
              sqlMode,
            }),
          true
        );
      }
    ),
};

const escapeEveryValue = {
  title: 'escape on every value, with every setting',
  shape: shapes.escape,
  run: (visit) => {
    for (const value of [...everyValue, ...markLookalikes, ...convertedValues])
      forEachSetting(
        (stringifyObjects, timezone, sqlMode) =>
          visit({ value, stringifyObjects, timezone, sqlMode }),
        true
      );
  },
};

const escapeIdEveryValue = {
  title: 'escapeId on every value and name, with every forbidQualified',
  shape: shapes.escapeId,
  run: (visit) =>
    forEachCombination(
      [[...identifiers, ...everyValue], settings.forbidQualified],
      ([value, forbidQualified]) => visit({ value, forbidQualified })
    ),
};

const toPositionalEveryQuery = {
  title: 'toPositional on named placeholders, with every SQL mode',
  shape: shapes.toPositional,
  run: (visit) => {
    const named = [
      ...namedQueries.map((sql) => constant(sql)),
      ...toPositionalCases.map(({ label, sql }) =>
        constant(sql, `/* ${label} */ ${JSON.stringify(sql)}`)
      ),
    ];
    const values = [
      ...positionalValues,
      ...toPositionalCases.map(({ label, values: caseValues }) =>
        constant(
          caseValues,
          `/* the values of ${label} */ ${sourceOf(caseValues)}`
        )
      ),
    ];

    forEachCombination(
      [named, values, [...sqlModes.accepted, ...sqlModes.refused]],
      ([sql, value, sqlMode]) => visit({ sql, values: value, sqlMode })
    );
  },
};

const escapeInMapEveryValue = (seed, total) => ({
  title: `escape passed to map, on each value alone, after another, and in generated lists, seed ${seed}`,
  shape: shapes.escapeInMap,
  run: (visit) => {
    const picker = createPicker(seed);
    const callback = mapCallbacks.passed;

    for (const item of everyValue) {
      visit({ value: listOf([item]), callback });
      visit({ value: listOf([constant('a'), item]), callback });
    }

    for (let round = 0; round < total; round++)
      visit({
        value: listOf(
          Array.from({ length: 1 + (picker.random() % 4) }, () =>
            picker.pick(everyValue)
          )
        ),
        callback,
      });
  },
});

const helperWithEverySetting = (shape, values) => ({
  title: `${shape.name} on each of its arguments, with every timezone and SQL mode`,
  shape,
  run: (visit) => {
    for (const value of values)
      forEachSetting(
        (_stringify, timezone, sqlMode) => visit({ value, timezone, sqlMode }),
        false
      );
  },
});

const randomList = (picker, depth) =>
  listOf(
    Array.from({ length: 1 + (picker.random() % 4) }, () =>
      depth > 0 && picker.chance(15)
        ? randomList(picker, depth - 1)
        : picker.pick(helperValues)
    )
  );

const randomObject = (picker) =>
  objectOf(
    Array.from({ length: 1 + (picker.random() % 4) }, (_, index) => [
      `${picker.pick(columnNames)}${index}`,
      picker.pick(helperValues),
    ])
  );

const helperOnRandomArguments = (shape, seed, total, createArgument) => ({
  title: `${shape.name} on generated arguments, seed ${seed}`,
  shape,
  run: (visit) => {
    const picker = createPicker(seed);

    for (let round = 0; round < total; round++)
      visit({
        value: createArgument(picker),
        ...picker.pickTimezoneAndSqlMode(),
      });
  },
});

const onLongStrings = (shape, argumentsOf) => ({
  title: `${shape.name} on long strings, with every SQL mode`,
  shape,
  run: (visit) =>
    forEachCombination([longStrings, sqlModes.accepted], ([value, sqlMode]) =>
      visit({
        ...argumentsOf(value),
        stringifyObjects: stringifyObjectsLeftOut,
        timezone: timezoneLeftOut,
        sqlMode,
      })
    ),
});

const bufferToStringEveryBuffer = {
  title:
    'bufferToString on each Buffer and Uint8Array, and on values that pass for one',
  shape: shapes.bufferToString,
  run: (visit) => {
    for (const value of helperArguments.buffers) visit({ value });
  },
};

/** Every section of the corpus, built from fixed seeds into the same calls on every run. */
export const sections = [
  formatGeneratedQueries(11, 60_000, false, []),
  formatGeneratedQueries(13, 20_000, true, []),
  formatGeneratedQueries(15, 20_000, false, judgeOpeners),
  formatWrittenQueries(17, 3000),
  formatOtherShapes(19, 100),
  formatBenchmarkQueries,
  formatMarkLookalikes,
  formatConvertedValues,
  onLongStrings(shapes.format, (value) => ({
    sql: selectOneValue,
    values: listOf([value]),
  })),
  escapeEveryValue,
  onLongStrings(shapes.escape, (value) => ({ value })),
  escapeInMapEveryValue(31, 5000),
  escapeIdEveryValue,
  toPositionalEveryQuery,
  helperWithEverySetting(shapes.arrayToList, helperArguments.lists),
  helperOnRandomArguments(shapes.arrayToList, 23, 5000, (picker) =>
    randomList(picker, 2)
  ),
  bufferToStringEveryBuffer,
  helperWithEverySetting(shapes.dateToString, helperArguments.dates),
  helperWithEverySetting(shapes.temporalToString, helperArguments.temporals),
  helperWithEverySetting(shapes.objectToValues, helperArguments.objects),
  helperOnRandomArguments(shapes.objectToValues, 29, 5000, randomObject),
];
