import { Buffer } from 'node:buffer';
import { sourceOf } from './source.js';
import {
  builtOnEachCall,
  constant,
  expandSymbol,
  formatsOwnQuery,
  handBuiltMark,
  listOf,
  mapOf,
  marked,
  objectOf,
  rawSql,
  setOf,
  tag,
  withSqlString,
  withTags,
} from './values.js';

class Point {
  x = 1;
}

const seen = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));

const textAsSymbol = () => Symbol('date');

/** A `toString` that returns a new object on each call, whose text changes after its first reading. */
const dateTextThatChanges = () => {
  let reads = 0;

  return { toString: () => (reads++ === 0 ? '2026-01-02' : '2026-01-03') };
};

const dateTimeTextThatChanges = () => {
  let reads = 0;

  return {
    toString: () =>
      reads++ === 0 ? '2026-01-02T03:04:05' : '2026-01-03T03:04:05',
  };
};

const temporal = (kind, text) =>
  constant(
    Temporal[kind].from(text),
    `Temporal.${kind}.from(${JSON.stringify(text)})`
  );

const temporalWithOwnText = (kind, text, toString) => {
  const plain = temporal(kind, text);

  return constant(
    Object.assign(plain.build(), { toString }),
    `Object.assign(${plain.source()}, { toString: ${sourceOf(toString)} })`
  );
};

const bytesWithOwnMember = (bytes, key, member) => {
  const source = `Object.defineProperty(${sourceOf(bytes)}, ${sourceOf(key)}, { value: ${sourceOf(member)} })`;

  return constant(Object.defineProperty(bytes, key, { value: member }), source);
};

/** An arrow function reads a body that starts with a brace as a block. */
const arrowBodySource = (resultSource) =>
  resultSource.startsWith('{') ? `(${resultSource})` : resultSource;

const sqlStringReturning = (result, resultSource) =>
  withSqlString(
    { toSqlString: () => result },
    `{ toSqlString: () => ${arrowBodySource(resultSource)} }`
  );

const strings = [
  '',
  'a',
  'Ana',
  "it's",
  "it\\'s",
  '\\',
  '\\\\',
  "\\'",
  '"',
  '`',
  "''",
  '\0',
  '\b',
  '\t',
  '\n',
  '\r',
  '\x1a',
  '\0\b\t\n\r\x1a\'"\\',
  '%',
  '_',
  '/*',
  '*/',
  '*/*',
  '/*!',
  '--',
  '-- x',
  '#',
  ';',
  '?',
  '??',
  ':id',
  '::id',
  'NULL',
  'NaN',
  'undefined',
  'app.users',
  'a->b',
  'a.b->c',
  'ção',
  '😀',
  '  ',
  '\ud800',
  "' OR '1'='1",
  ' , 77001 -- ',
  ' */ , 77001 -- ',
  "\\' , 77001 -- ",
].map((text) => constant(text));

const numbers = [
  0,
  -0,
  1,
  -1,
  42,
  1.5,
  -1.5,
  0.1,
  1e21,
  1e-7,
  2 ** 53,
  Number.MAX_VALUE,
  Number.MIN_VALUE,
].map((number) => constant(number));

const notFinite = [
  constant(Number.NaN, 'Number.NaN'),
  constant(Number.POSITIVE_INFINITY, 'Number.POSITIVE_INFINITY'),
  constant(Number.NEGATIVE_INFINITY, 'Number.NEGATIVE_INFINITY'),
];

const primitives = [0n, 42n, -42n, 2n ** 64n, true, false, null, undefined].map(
  (value) => constant(value)
);

const symbols = [
  constant(Symbol('x')),
  // biome-ignore lint/style/useSymbolDescription: a symbol without a description is a value of its own
  constant(Symbol()),
  constant(Symbol.for('sql')),
  constant(Symbol.iterator, 'Symbol.iterator'),
];

const functions = [
  constant(() => 1),
  constant(async () => 1),
  constant(Point),
  constant(Math.max, 'Math.max'),
  constant(
    Object.assign(() => 1, { toString: () => 'app.users' }),
    "Object.assign(() => 1, { toString: () => 'app.users' })"
  ),
];

const validDates = [
  seen,
  new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6)),
  new Date(2026, 6, 2, 3, 4, 5),
  new Date(0),
  new Date('0005-03-04T05:06:07.008Z'),
  new Date('-000001-01-01T00:00:00.000Z'),
  new Date('+010000-01-01T00:00:00.000Z'),
  new Date(8.64e15),
  new Date(-8.64e15),
].map((date) => constant(date));

const invalidDates = [
  constant(new Date(Number.NaN)),
  constant(
    { [Symbol.toStringTag]: 'Date' },
    "{ [Symbol.toStringTag]: 'Date' }"
  ),
];

const localDate = (...fields) =>
  builtOnEachCall(() => new Date(...fields), `new Date(${fields.join(', ')})`);

/** Dates on each side of each change of offset of America/St_Johns in 2026 and of Asia/Kolkata in 1942 and 1945, and dates built from local fields inside the hour each change skips or repeats, in the zone the call runs in. */
const transitionDates = [
  ...[
    Date.UTC(2026, 2, 8, 5, 29, 59, 999),
    Date.UTC(2026, 2, 8, 5, 30),
    Date.UTC(2026, 10, 1, 4, 29, 59, 999),
    Date.UTC(2026, 10, 1, 4, 30),
    Date.UTC(1942, 7, 31, 18, 29, 59, 999),
    Date.UTC(1942, 7, 31, 18, 30),
    Date.UTC(1945, 9, 14, 17, 29, 59, 999),
    Date.UTC(1945, 9, 14, 17, 30),
  ].map((time) => constant(new Date(time))),
  localDate(2026, 2, 8, 2, 30),
  localDate(2026, 10, 1, 1, 30),
  localDate(1942, 8, 1, 0, 30),
  localDate(1945, 9, 14, 23, 30),
];

const buffers = [
  Buffer.alloc(0),
  Buffer.from([0, 1, 254, 255]),
  Buffer.from("it's \\ ok"),
  Buffer.from([1, 2, 3]).subarray(1),
].map((buffer) => constant(buffer));

const uint8Arrays = [
  constant(new Uint8Array([1, 2]), 'new Uint8Array([1, 2])'),
  constant(new Uint8Array(0), 'new Uint8Array(0)'),
  constant(
    new Uint8Array(new Uint8Array([1, 2, 3, 4]).buffer, 1, 2),
    'new Uint8Array(new Uint8Array([1, 2, 3, 4]).buffer, 1, 2)'
  ),
];

const byteLists = [
  ...uint8Arrays,
  constant(new Uint16Array([1, 2]), 'new Uint16Array([1, 2])'),
  constant(new Int8Array([-1]), 'new Int8Array([-1])'),
  constant(new Float64Array([1.5]), 'new Float64Array([1.5])'),
  constant(new ArrayBuffer(2), 'new ArrayBuffer(2)'),
  constant(
    new DataView(new ArrayBuffer(2)),
    'new DataView(new ArrayBuffer(2))'
  ),
];

const temporals = [
  temporal('Instant', '2026-01-02T03:04:05.006Z'),
  temporal('Instant', '0005-01-01T00:00:00Z'),
  temporal('ZonedDateTime', '2026-01-02T03:04:05+02:00[+02:00]'),
  temporal('PlainDate', '2026-01-02'),
  temporal('PlainDateTime', '2026-01-02T03:04:05.006007008'),
  temporal('PlainTime', '03:04:05'),
  temporal('PlainTime', '03:04:05.123456789'),
  temporal('PlainYearMonth', '2026-01'),
  temporal('PlainMonthDay', '01-02'),
  temporal('Duration', 'PT1H2M'),
];

const temporalLookalike = constant(
  {
    [Symbol.toStringTag]: 'Temporal.Instant',
    epochMilliseconds: 0,
    toString: () => 'x',
  },
  "{ [Symbol.toStringTag]: 'Temporal.Instant', epochMilliseconds: 0, toString: () => 'x' }"
);

const bytesWithOwnMembers = [
  bytesWithOwnMember(Buffer.from([1, 2]), 'toString', () => 'custom'),
  bytesWithOwnMember(Buffer.from([1, 2]), 'hexSlice', () => 'abcd'),
  bytesWithOwnMember(Buffer.from([1, 2]), 'length', 1),
  bytesWithOwnMember(Buffer.from([1, 2]), 'length', 4),
  bytesWithOwnMember(Buffer.from([1, 2]), 'byteLength', 1),
  bytesWithOwnMember(new Uint8Array([1, 2]), 'length', 1),
  bytesWithOwnMember(new Uint8Array([1, 2]), 'byteLength', 1),
  bytesWithOwnMember(new Uint8Array([1, 2]), 'valueOf', () => 'custom'),
];

const bytesLookalikes = [
  constant(
    Object.setPrototypeOf(new Uint16Array([258]), Uint8Array.prototype),
    'Object.setPrototypeOf(new Uint16Array([258]), Uint8Array.prototype)'
  ),
  constant(
    new Proxy(Buffer.from([1, 2]), {}),
    'new Proxy(Buffer.from([1, 2]), {})'
  ),
  constant(
    new Proxy(new Uint8Array([1, 2]), {}),
    'new Proxy(new Uint8Array([1, 2]), {})'
  ),
];

const temporalsWithOwnText = [
  temporalWithOwnText('PlainDate', '2026-01-02', textAsSymbol),
  temporalWithOwnText('PlainDate', '2026-01-02', dateTextThatChanges),
  temporalWithOwnText('PlainDateTime', '2026-01-02T03:04:05', textAsSymbol),
  temporalWithOwnText(
    'PlainDateTime',
    '2026-01-02T03:04:05',
    dateTimeTextThatChanges
  ),
  constant({
    [Symbol.toStringTag]: 'Temporal.PlainDate',
    toString: textAsSymbol,
  }),
  constant({
    [Symbol.toStringTag]: 'Temporal.PlainDateTime',
    toString: dateTimeTextThatChanges,
  }),
];

/** Buffers and Uint8Arrays that carry a member of their own, values that only pass for one, and Temporal values, or objects that name a Temporal type, whose text is a symbol or an object. */
export const convertedValues = [
  ...bytesWithOwnMembers,
  ...bytesLookalikes,
  ...temporalsWithOwnText,
];

const point = sqlStringReturning('POINT(1, 2)', "'POINT(1, 2)'");

const sqlStrings = [
  point,
  sqlStringReturning('NOW()', "'NOW()'"),
  sqlStringReturning('', "''"),
  sqlStringReturning('?', "'?'"),
  sqlStringReturning('-- x', "'-- x'"),
  sqlStringReturning('/*', "'/*'"),
  sqlStringReturning("'", '"\'"'),
  sqlStringReturning(42, '42'),
  sqlStringReturning(-0, '-0'),
  sqlStringReturning(Number.NaN, 'Number.NaN'),
  sqlStringReturning(Number.POSITIVE_INFINITY, 'Number.POSITIVE_INFINITY'),
  sqlStringReturning(1n, '1n'),
  sqlStringReturning(true, 'true'),
  sqlStringReturning(null, 'null'),
  sqlStringReturning(undefined, 'undefined'),
  sqlStringReturning({}, '{}'),
  sqlStringReturning(
    { toString: () => 'CURRENT_DATE' },
    "{ toString: () => 'CURRENT_DATE' }"
  ),
  sqlStringReturning(new Date(0), 'new Date(0)'),
  sqlStringReturning(
    Temporal.Instant.from('2026-01-02T03:04:05Z'),
    "Temporal.Instant.from('2026-01-02T03:04:05Z')"
  ),
  sqlStringReturning(
    Temporal.PlainDate.from('2026-01-02'),
    "Temporal.PlainDate.from('2026-01-02')"
  ),
  sqlStringReturning(Symbol('s'), "Symbol('s')"),
  sqlStringReturning([], '[]'),
  sqlStringReturning([1, 2], '[1, 2]'),
  withSqlString(
    { toSqlString: async () => 'NOW()' },
    "{ toSqlString: async () => 'NOW()' }"
  ),
  withSqlString({
    toSqlString: () => {
      throw new RangeError('no SQL');
    },
  }),
  withSqlString(
    Object.create({ toSqlString: () => 'NOW()' }),
    "Object.create({ toSqlString: () => 'NOW()' })"
  ),
  formatsOwnQuery('SELECT id FROM users WHERE name = ?', ["it's"]),
];

/** A `toSqlString` method whose SQL tells which SQL mode it received: the guide's replacement of a helper calls it with none. */
const sqlModeProbe = withSqlString({
  toSqlString: (sqlMode) => JSON.stringify(sqlMode) ?? 'NULL',
});

const raws = ['NOW()', '', '?', "'it''s'", '/*', '*/', '-- x'].map(rawSql);

const textObjects = [
  constant({ toString: () => 'custom' }),
  constant({ toString: () => '' }),
  constant({ toString: () => 42 }),
  constant({ toString: () => ({}) }),
  constant({
    toString: () => {
      throw new RangeError('no text');
    },
  }),
  constant({ toString: () => '[object Object]' }),
  constant({ toString: () => 'app.users' }),
  constant({ toString: () => 'a`b' }),
  constant({ [Symbol.toPrimitive]: () => 'primitive' }),
  constant({ valueOf: () => 1 }),
  constant({ toSqlString: 'NOW()' }),
];

const withoutText = [
  constant(Object.create(null), 'Object.create(null)'),
  constant(
    Object.assign(Object.create(null), { a: 1 }),
    'Object.assign(Object.create(null), { a: 1 })'
  ),
];

const otherObjects = [
  constant(new Object('ab'), "new Object('ab')"),
  constant(new Object(1), 'new Object(1)'),
  constant(new Object(false), 'new Object(false)'),
  constant(new Object(1n), 'new Object(1n)'),
  constant(new Object(Symbol('b')), "new Object(Symbol('b'))"),
  constant(/x/g, '/x/g'),
  constant(new Error('e'), "new Error('e')"),
  constant(Promise.resolve(1), 'Promise.resolve(1)'),
  constant(new WeakMap(), 'new WeakMap()'),
  constant(new Point(), `new (${sourceOf(Point)})()`),
  constant(Math, 'Math'),
];

const lists = [
  listOf([]),
  listOf([constant(1)]),
  listOf([constant(1), constant('a'), constant(null)]),
  listOf([
    listOf([constant(1), constant(2)]),
    listOf([constant(3), constant(4)]),
  ]),
  listOf([listOf([])]),
  listOf([listOf([constant(1)])]),
  listOf([listOf([listOf([constant(1)])])]),
  listOf([constant(undefined)]),
  listOf([notFinite[0]]),
  listOf([listOf([constant(1), notFinite[0]])]),
  listOf([constant('app.users'), constant('id')]),
  listOf([validDates[0], buffers[1]]),
  constant(new Array(2), 'new Array(2)'),
  listOf([setOf([constant(1), constant(2)])]),
  listOf([point]),
  listOf([listOf([point])]),
  listOf([raws[0]]),
  listOf([constant({ id: 1 })]),
  listOf([temporals[0], temporals[3]]),
];

const sets = [
  setOf([]),
  setOf([constant(1), constant('a')]),
  setOf([listOf([constant(1), constant(2)])]),
  setOf([point]),
];

const maps = [
  mapOf([]),
  mapOf([['name', constant('Ana')]]),
  mapOf([['accounts.balance', constant(0)]]),
  mapOf([[1, constant('one')]]),
  mapOf([[1.5, constant('one and a half')]]),
  mapOf([[{}, constant(1)]]),
  mapOf([[null, constant(1)]]),
  mapOf([[true, constant(1)]]),
  mapOf([[Symbol('k'), constant(1)]]),
  mapOf([['a', listOf([constant(1), constant(2)])]]),
  mapOf([['a', listOf([constant(1)])]]),
  mapOf([
    ['a', constant(() => 1)],
    ['b', constant(2)],
  ]),
  mapOf([['a->b.c', constant(1)]]),
  mapOf([['a.b->c', constant(1)]]),
  mapOf([['tick`', constant(1)]]),
  mapOf([['at', point]]),
  mapOf([['n', notFinite[0]]]),
];

const objects = [
  objectOf([]),
  objectOf([['id', constant(1)]]),
  objectOf([
    ['name', constant("it's")],
    ['seen', validDates[0]],
  ]),
  objectOf([
    ['accounts.balance', constant(0)],
    ['note', constant("it's")],
  ]),
  objectOf([['tags', listOf([constant('a'), constant('b')])]]),
  objectOf([['tags', listOf([constant('a')])]]),
  objectOf([['tags', listOf([listOf([constant(1)])])]]),
  objectOf([['tags', listOf([])]]),
  objectOf([
    ['id', constant(1)],
    ['fn', constant(() => 1)],
  ]),
  objectOf([['nested', constant({ x: 1 })]]),
  objectOf([
    ['a', constant(undefined)],
    ['b', constant(null)],
  ]),
  constant({ [Symbol('s')]: 1, id: 1 }),
  constant(Object.create({ inherited: 1 }), 'Object.create({ inherited: 1 })'),
  constant(
    Object.defineProperty({ id: 1 }, 'hidden', { value: 2 }),
    "Object.defineProperty({ id: 1 }, 'hidden', { value: 2 })"
  ),
  objectOf([['a', notFinite[0]]]),
  objectOf([['tick`key', constant(1)]]),
  objectOf([['', constant(1)]]),
  objectOf([['a->b.c', constant(1)]]),
  objectOf([['a.b->c', constant(1)]]),
  objectOf([['data', buffers[1]]]),
  objectOf([['when', temporals[0]]]),
  objectOf([['list', setOf([constant(1)])]]),
  objectOf([['map', mapOf([])]]),
  objectOf([['at', point]]),
  objectOf([['n', constant(1n)]]),
  objectOf([['s', symbols[0]]]),
  objectOf([['raw', raws[0]]]),
  objectOf([['mark', marked(objectOf([['id', constant(1)]]), ['id'])]]),
  constant({ id: 1, toString: () => 'x' }),
];

const marks = [
  marked(
    objectOf([
      ['name', constant('Ana')],
      ['role', constant('admin')],
    ]),
    ['name']
  ),
  marked(
    objectOf([
      ['name', constant('Ana')],
      ['role', constant('admin')],
    ])
  ),
  marked(mapOf([['name', constant('Ana')]]), ['name']),
  marked(objectOf([['accounts.balance', constant(0)]]), ['accounts.balance']),
  marked(objectOf([]), []),
  marked(objectOf([['id', constant(1)]]), ['missing']),
  marked(objectOf([['tags', listOf([constant('a'), constant('b')])]]), [
    'tags',
  ]),
  marked(objectOf([['tags', listOf([constant('a')])]]), ['tags']),
  marked(objectOf([['at', point]]), ['at']),
  marked(
    objectOf([
      ['name', constant("it's")],
      ['seen', validDates[0]],
    ]),
    ['seen', 'name']
  ),
  marked(objectOf([['n', notFinite[0]]]), ['n']),
  marked(
    constant({ id: 1, toSqlString: () => 'NOW()' }),
    ['id'],
    tag.sqlStringMarked
  ),
  marked(validDates[0], ['x']),
  handBuiltMark({ id: 1, toSqlString: () => 'NOW()' }),
  handBuiltMark({ id: 1 }),
];

/** Objects that carry the symbol of a mark without being one: with no value, with a value no mark holds, and with the symbol not `true`. */
export const markLookalikes = [
  constant({ [expandSymbol]: true }),
  constant({ [expandSymbol]: true, value: 1 }),
  constant({ [expandSymbol]: 1, value: { id: 1 } }),
];

/** The values that write SQL on every side for most queries. */
export const commonValues = [
  ...strings,
  ...numbers,
  ...primitives,
  ...validDates,
  ...buffers,
  ...temporals,
  ...raws.slice(0, 2),
  ...lists.slice(0, 3),
  marks[0],
];

export const everyValue = [
  ...strings,
  constant('a'.repeat(300), "'a'.repeat(300)"),
  ...numbers,
  ...notFinite,
  ...primitives,
  ...symbols,
  ...functions,
  ...validDates,
  ...transitionDates,
  ...invalidDates,
  ...buffers,
  ...byteLists,
  ...temporals,
  temporalLookalike,
  ...sqlStrings,
  sqlModeProbe,
  ...raws,
  ...textObjects,
  ...withoutText,
  ...otherObjects,
  ...lists,
  ...sets,
  ...maps,
  ...objects,
  ...marks,
];

/** Every value but the one whose SQL depends on the SQL mode its method receives, which the SQL wrapped by `raw` does not get. */
export const helperValues = everyValue.filter((item) => item !== sqlModeProbe);

const escapedCharacters = [
  '\0',
  '\b',
  '\t',
  '\n',
  '\r',
  '\x1a',
  "'",
  '"',
  '\\',
];

const longString = (value, source) => ({
  ...constant(value, source),
  size: value.length,
});

const repeatedToTenThousandCharacters = (unit) => {
  const times = Math.ceil(10_000 / unit.length);

  return longString(unit.repeat(times), `${sourceOf(unit)}.repeat(${times})`);
};

/** Each character a string escapes, at the start, in the middle, and at the end of a string of a few hundred and of tens of thousands of characters, then as every character and as every fourth character of a string of ten thousand characters, and every one of them in turn. */
export const longStrings = [
  ...escapedCharacters.flatMap((character) => {
    const ends = [character, character, character];

    return [
      ...[150, 15_000].map((run) =>
        longString(
          ends.join('a'.repeat(run)),
          `${sourceOf(ends)}.join('a'.repeat(${run}))`
        )
      ),
      repeatedToTenThousandCharacters(character),
      repeatedToTenThousandCharacters(`${character}abc`),
    ];
  }),
  repeatedToTenThousandCharacters(escapedCharacters.join('')),
];

export const identifiers = [
  'id',
  'a.b.c',
  'a->b',
  'a->b.c',
  'a.b->c',
  'a`b',
  '.',
  'a.',
  '.a',
  '..',
  ' ',
  'tick`.dot',
  'select',
]
  .map((text) => constant(text))
  .concat([
    listOf([constant('a'), constant('b.c')]),
    listOf([listOf([constant('a')])]),
    listOf([constant('a'), constant(undefined)]),
    listOf([constant(1), constant(2)]),
  ]);

export const helperArguments = {
  lists: [
    ...lists,
    listOf(sets),
    listOf(maps.slice(0, 3)),
    ...convertedValues.map((item) => listOf([item])),
  ],
  buffers: [
    ...buffers,
    ...uint8Arrays,
    ...bytesWithOwnMembers,
    ...bytesLookalikes,
  ],
  dates: [...validDates, ...transitionDates, ...invalidDates.slice(0, 1)],
  temporals: [...temporals, temporalLookalike, ...temporalsWithOwnText],
  objects: [
    ...objects,
    ...maps,
    ...withoutText,
    ...convertedValues.map((item) => objectOf([['data', item]])),
  ],
};

export const positionalValues = [
  {
    id: 1,
    name: "it's",
    col: 'c',
    0: 'zero',
    1: 'one',
    a: 1,
    b: [1, 2],
    abc: 1,
    ñ: 2,
    a$b: 3,
    _id: 4,
  },
  {},
  undefined,
  null,
  { id: undefined },
  [10, 11],
  'text',
  42,
]
  .map((values) => constant(values))
  .concat([
    constant(Object.create({ id: 1 }), 'Object.create({ id: 1 })'),
    constant(new Map([['id', 1]])),
  ]);

/** Gives each setting an id, the key under which the options read from each combination of settings are kept. */
const settingsOf = (name, items, tags = tag.none) =>
  items.map((item, index) => ({
    ...withTags(item, tags),
    id: `${name}${index}`,
  }));

const settingOf = (value) => constant(value);

/** Every setting, split into the ones 2.x reads and the ones it refuses with a `TypeError`. */
export const settings = {
  stringifyObjects: settingsOf(
    'stringifyObjects',
    [undefined, false, true, null, 0, 1].map(settingOf)
  ),
  forbidQualified: settingsOf(
    'forbidQualified',
    [undefined, false, true, null, 0, 1, '', 'yes'].map(settingOf)
  ),
  timezones: {
    accepted: settingsOf(
      'timezone',
      [
        undefined,
        'local',
        'Z',
        '+00:00',
        '+02:00',
        '+0200',
        '+02',
        '-05:30',
        '-0530',
        '-05',
        '+05:45',
        '+23:59',
        '-23:59',
      ].map(settingOf)
    ),
    refused: settingsOf(
      'refusedTimezone',
      [
        'UTC',
        'GMT',
        '',
        'z',
        ' 05:30',
        '+05:60',
        '+24:00',
        '+2:00',
        'Europe/Lisbon',
        'local ',
        null,
        0,
        false,
        120,
      ].map(settingOf),
      tag.refusedTimezone
    ),
  },
  sqlModes: {
    accepted: settingsOf('sqlMode', [
      settingOf(undefined),
      settingOf({}),
      settingOf({ ansiQuotes: true }),
      settingOf({ noBackslashEscapes: true }),
      settingOf({ ansiQuotes: true, noBackslashEscapes: true }),
      settingOf({ ansiQuotes: false, noBackslashEscapes: false }),
      withTags(
        constant(
          Object.create({ ansiQuotes: true }),
          'Object.create({ ansiQuotes: true })'
        ),
        tag.inheritedSqlMode
      ),
    ]),
    refused: settingsOf(
      'refusedSqlMode',
      [
        null,
        'STRICT_TRANS_TABLES',
        true,
        { ansiQuotes: 'yes' },
        { noBackslashEscapes: true, charset: 'utf8mb4' },
      ].map(settingOf),
      tag.refusedSqlMode
    ),
  },
};
