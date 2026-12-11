import type { EscapeOptions, SqlMode } from '../src/index.ts';
import type { Callee } from './__utils__/callWith.ts';
import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  createOptions,
  escape,
  escapeId,
  expand,
  raw,
  toPositional,
} from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { callWith } from './__utils__/callWith.ts';
import { format } from './__utils__/format.ts';
import { notBoolean } from './__utils__/notBoolean.ts';
import { notObject } from './__utils__/notObject.ts';
import { timezoneNotString } from './__utils__/timezoneNotString.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unknownSqlMode } from './__utils__/unknownSqlMode.ts';
import { unknownUnsafeUse } from './__utils__/unknownUnsafeUse.ts';

type Outcome =
  | { readonly written: unknown }
  | { readonly thrown: string; readonly message: string };

const date = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const instant = Temporal.Instant.from('2026-01-02T03:04:05Z');
const escapeOptions = 'timezone, sqlMode, and unsafe';
const escapeUses = 'expandObjects, toSqlString, and qualifiedNames';
const sqlString = { toSqlString: () => 'NOW()' };
const dottedMark = expand(
  { 'app.id': 1, note: "it's" },
  { columns: ['app.id', 'note'] }
);
const choices: Readonly<Record<string, readonly unknown[]>> = {
  timezone: ['local', 'Z', '-05:30'],
  sqlMode: [
    {},
    { ansiQuotes: true },
    { noBackslashEscapes: true },
    { ansiQuotes: true, noBackslashEscapes: true },
    { ansiQuotes: false, noBackslashEscapes: undefined },
  ],
  unsafe: [
    {},
    { expandObjects: true },
    { expandObjects: false },
    { toSqlString: true },
    { qualifiedNames: true },
    { qualifiedNames: false },
    { expandObjects: true, toSqlString: true, qualifiedNames: true },
  ],
};
const combinations = Object.entries(choices).reduce<Record<string, unknown>[]>(
  (combined, [name, values]) =>
    combined.flatMap((options) => [
      options,
      ...values.map((value) => ({ ...options, [name]: value })),
    ]),
  [{}]
);
const functions: readonly {
  readonly name: string;
  readonly callee: Callee;
  readonly argumentLists: readonly (readonly unknown[])[];
}[] = [
  {
    name: 'format',
    callee: format,
    argumentLists: [
      [
        'UPDATE t SET ? WHERE note = ? AND at = ? AND ?? = 1',
        [{ id: 1 }, "it's\\", date, 'app.users'],
      ],
      ['SELECT "dir\\" FROM t WHERE id = ?', [1]],
      ['SELECT 1', []],
      ['SELECT ?, ? FROM ??', [sqlString, raw('1'), ['app.users', 'b']]],
      ['UPDATE t SET ?', [sqlString]],
      ['UPDATE t SET ? WHERE ?', [dottedMark, new Map([['app.id', 1]])]],
      ['UPDATE t SET ?', [{ 'app.id': date }]],
    ],
  },
  {
    name: 'escape',
    callee: escape,
    argumentLists: [
      [{ id: 1 }],
      ["it's\\"],
      [date],
      [sqlString],
      [raw('1')],
      [dottedMark],
      [new Map([['app.id', date]])],
      [[date, "it's"]],
      [expand({ at: date, note: "it's" }, { columns: ['at', 'note'] })],
      [instant],
    ],
  },
  {
    name: 'escapeId',
    callee: escapeId,
    argumentLists: [['app.users'], [['app.users', 'b']]],
  },
  {
    name: 'toPositional',
    callee: toPositional,
    argumentLists: [
      ['SELECT "dir\\" FROM t WHERE id = :id', { id: 1 }],
      ['SELECT 1', {}],
    ],
  },
];

const outcomeOf = (call: () => unknown): Outcome => {
  try {
    return { written: call() };
  } catch (error) {
    if (!(error instanceof Error)) throw error;

    return { thrown: error.name, message: error.message };
  }
};

const outcomesIn = (
  callee: Callee,
  argumentLists: readonly (readonly unknown[])[],
  optionsOf: (options: Record<string, unknown>) => unknown
): Outcome[] =>
  combinations.flatMap((options) =>
    argumentLists.map((argumentList) =>
      outcomeOf(() => callWith(callee, ...argumentList, optionsOf(options))())
    )
  );

describe('createOptions: a prepared object writes what the same plain object writes', () => {
  for (const { name, callee, argumentLists } of functions)
    it(`should match the plain object in ${name}, for every combination of options`, () => {
      const plain = outcomesIn(callee, argumentLists, (options) => options);
      const prepared = outcomesIn(callee, argumentLists, (options) =>
        callWith(createOptions, options)()
      );

      assert.deepStrictEqual(prepared, plain);
    });
});

describe('createOptions: the options are read once, when it is called, as strictly as each call reads them', () => {
  const rejected = [
    {
      name: 'an unknown option',
      options: { timezon: 'Z' },
      error: unknownOption('timezon', escapeOptions),
    },
    {
      name: 'an own __proto__ option',
      options: JSON.parse('{ "__proto__": { "timezone": "Z" } }'),
      error: unknownOption('__proto__', escapeOptions),
    },
    {
      name: 'a SQL mode given where the options go',
      options: { noBackslashEscapes: true },
      error: unknownOption('noBackslashEscapes', escapeOptions),
    },
    {
      name: 'an own __proto__ SQL mode',
      options: {
        sqlMode: JSON.parse('{ "__proto__": { "noBackslashEscapes": true } }'),
      },
      error: unknownSqlMode('__proto__'),
    },
    {
      name: 'a SQL mode that refers to itself',
      options: (() => {
        const sqlMode: Record<string, unknown> = {};

        sqlMode.sqlMode = sqlMode;

        return { sqlMode };
      })(),
      error: unknownSqlMode('sqlMode'),
    },
    {
      name: 'an unknown name inside unsafe',
      options: { unsafe: { allColumns: true } },
      error: unknownUnsafeUse('allColumns', escapeUses),
    },
    {
      name: 'a number as expandObjects',
      options: { unsafe: { expandObjects: 1 } },
      error: notBoolean('unsafe.expandObjects', 'number'),
    },
    {
      name: 'a string as qualifiedNames',
      options: { unsafe: { qualifiedNames: 'yes' } },
      error: notBoolean('unsafe.qualifiedNames', 'string'),
    },
    {
      name: 'null as toSqlString',
      options: { unsafe: { toSqlString: null } },
      error: notBoolean('unsafe.toSqlString', 'null'),
    },
    {
      name: 'a date as the timezone',
      options: { timezone: new Date(0) },
      error: timezoneNotString('object'),
    },
  ];
  const notObjects = [
    { value: 'Z', received: 'string' },
    { value: true, received: 'boolean' },
    { value: null, received: 'null' },
    { value: [], received: 'array' },
  ];

  const rejectedWithGetter = [
    {
      name: 'an unknown option',
      optionsOf: (read: () => unknown) =>
        Object.defineProperty({}, 'timezon', { get: read, enumerable: true }),
      error: unknownOption('timezon', escapeOptions),
    },
    {
      name: 'an unknown SQL mode',
      optionsOf: (read: () => unknown) => ({
        sqlMode: Object.defineProperty({}, 'strict', { get: read }),
      }),
      error: unknownSqlMode('strict'),
    },
    {
      name: 'an unknown name inside unsafe',
      optionsOf: (read: () => unknown) => ({
        unsafe: Object.defineProperty({}, 'allColumns', {
          get: read,
          enumerable: true,
        }),
      }),
      error: unknownUnsafeUse('allColumns', escapeUses),
    },
    {
      name: 'an option named after a method that every object inherits',
      optionsOf: (read: () => unknown) =>
        Object.defineProperty({}, 'toString', { get: read, enumerable: true }),
      error: unknownOption('toString', escapeOptions),
    },
    {
      name: 'a SQL mode named after a method that every object inherits',
      optionsOf: (read: () => unknown) => ({
        sqlMode: Object.defineProperty({}, 'hasOwnProperty', { get: read }),
      }),
      error: unknownSqlMode('hasOwnProperty'),
    },
    {
      name: 'an unsafe use named after a method that every object inherits',
      optionsOf: (read: () => unknown) => ({
        unsafe: Object.defineProperty({}, 'valueOf', { get: read }),
      }),
      error: unknownUnsafeUse('valueOf', escapeUses),
    },
    {
      name: 'an invalid timezone before an unknown option',
      optionsOf: (read: () => unknown) =>
        Object.defineProperty({ timezone: 2 }, 'timezon', {
          get: read,
          enumerable: true,
        }),
      error: timezoneNotString('number'),
    },
  ];

  for (const { name, options, error } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(callWith(createOptions, options), error);
    });

  for (const { name, optionsOf, error } of rejectedWithGetter)
    it(`should reject ${name} without running the getter of the unknown name`, () => {
      let reads = 0;
      const options = optionsOf(() => {
        reads++;

        return 'Z';
      });

      assert.throws(callWith(createOptions, options), error);
      assert.strictEqual(reads, 0);
    });

  for (const { value, received } of notObjects)
    it(`should reject ${received} as the options`, () => {
      assert.throws(
        callWith(createOptions, value),
        notObject('argument options', received)
      );
    });

  it('should reject an invalid setting that a call would not read', () => {
    const options = { sqlMode: { noBackslashEscapes: 1 } };
    const formatted = callWith(format, 'SELECT 1', [], options)();
    const converted = callWith(toPositional, 'SELECT 1', {}, options)();

    assert.strictEqual(formatted, 'SELECT 1');
    assert.deepStrictEqual(converted, { sql: 'SELECT 1', values: [] });
    assert.throws(
      callWith(createOptions, options),
      notBoolean('sqlMode.noBackslashEscapes', 'number')
    );
  });

  it('should prepare no options as writing without options', () => {
    const prepared = createOptions();
    const text = escape("it's", prepared);
    const name = escapeId('app.users', prepared);

    assert.strictEqual(text, "'it\\'s'");
    assert.strictEqual(name, '`app.users`');
  });

  it('should read a setting that is not enumerable and ignore an inherited one', () => {
    const prepared = createOptions(
      Object.defineProperty(Object.create({ timezone: '+02:00' }), 'sqlMode', {
        value: { noBackslashEscapes: true },
      })
    );
    const text = escape("it's", prepared);
    const written = escape(new Date(2026, 0, 2, 3, 4, 5), prepared);

    assert.strictEqual(text, "'it''s'");
    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
  });

  it('should never run a getter set on Object.prototype.unsafe, nor turn on an unsafe use it returns', () => {
    let reads = 0;
    const writtenWithInheritedUnsafe = (): string[] => {
      // biome-ignore lint/nursery/noExtendNative: testing what a getter set on Object.prototype changes, removed right after the calls
      Object.defineProperty(Object.prototype, 'unsafe', {
        get: () => {
          reads++;

          return {
            expandObjects: true,
            toSqlString: true,
            qualifiedNames: true,
          };
        },
        configurable: true,
      });

      try {
        const prepared = createOptions();

        return [
          escape({ id: 1 }, prepared),
          escape(sqlString, prepared),
          escapeId('app.users', prepared),
          format(
            'SELECT ?? FROM t WHERE a = ?',
            ['app.users', sqlString],
            prepared
          ),
        ];
      } finally {
        Reflect.deleteProperty(Object.prototype, 'unsafe');
      }
    };
    const written = writtenWithInheritedUnsafe();

    assert.strictEqual(reads, 0);
    assert.deepStrictEqual(written, [
      "'[object Object]'",
      "'[object Object]'",
      '`app.users`',
      "SELECT `app.users` FROM t WHERE a = '[object Object]'",
    ]);
  });

  it('should prepare the same object whatever Object.prototype holds under the names of a property descriptor', () => {
    let reads = 0;
    const descriptorNames = [
      'get',
      'set',
      'value',
      'enumerable',
      'writable',
      'configurable',
    ];
    const preparedWhileInherited = (
      name: string,
      inherited: PropertyDescriptor
    ): EscapeOptions => {
      // biome-ignore lint/nursery/noExtendNative: testing what a property set on Object.prototype changes, removed right after the call
      Object.defineProperty(Object.prototype, name, inherited);

      try {
        return createOptions({
          timezone: 'Z',
          sqlMode: { noBackslashEscapes: true },
          unsafe: { expandObjects: true },
        });
      } finally {
        Reflect.deleteProperty(Object.prototype, name);
      }
    };
    const writtenWith = (prepared: EscapeOptions): unknown[] => [
      escape("it's", prepared),
      escape(date, prepared),
      escape({ id: 1 }, prepared),
      Reflect.ownKeys({ ...prepared }),
    ];
    const outcomes = descriptorNames.flatMap((name) =>
      [
        {
          get: () => {
            reads++;

            return name === 'get' || name === 'set' ? () => 'Z' : true;
          },
          configurable: true,
        },
        { value: true, writable: true, configurable: true },
      ].map((inherited) =>
        outcomeOf(() => writtenWith(preparedWhileInherited(name, inherited)))
      )
    );

    assert.strictEqual(reads, 0);
    assert.deepStrictEqual(
      outcomes,
      Array.from({ length: descriptorNames.length * 2 }, () => ({
        written: [
          "'it''s'",
          "'2026-01-02 03:04:05.000'",
          '`id` = 1',
          ['timezone', 'sqlMode', 'unsafe'],
        ],
      }))
    );
  });

  it('should hold the value it accepted from a getter that changes on each read', () => {
    let reads = 0;
    const prepared = callWith(createOptions, {
      get timezone() {
        reads++;

        return reads === 1 ? 'Z' : 2;
      },
    })();
    const written = callWith(escape, date, prepared)();
    const writtenFromItsSettings = callWith(escape, date, { ...prepared })();

    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
    assert.strictEqual(writtenFromItsSettings, "'2026-01-02 03:04:05.000'");
  });
});

describe('createOptions: a function throws for an option it does not take, as for the plain object', () => {
  it('should reject each option the function does not take', () => {
    assert.throws(
      callWith(escapeId, 'app.users', createOptions({ timezone: 'Z' })),
      unknownOption('timezone', 'unsafe')
    );
    assert.throws(
      callWith(
        toPositional,
        'SELECT :id',
        { id: 1 },
        createOptions({ sqlMode: { ansiQuotes: true }, timezone: 'Z' })
      ),
      unknownOption('timezone', 'sqlMode')
    );
    assert.throws(
      callWith(
        escapeId,
        'app.users',
        createOptions({ unsafe: { toSqlString: false } })
      ),
      unknownUnsafeUse('toSqlString', 'qualifiedNames')
    );
  });

  it('should reject unsafe set to undefined in toPositional, which takes no unsafe use, as for the plain object', () => {
    const prepared = createOptions({ unsafe: undefined });

    assert.throws(
      callWith(toPositional, 'SELECT :id', { id: 1 }, prepared),
      unknownOption('unsafe', 'sqlMode')
    );
    assert.throws(
      callWith(toPositional, 'SELECT :id', { id: 1 }, { unsafe: undefined }),
      unknownOption('unsafe', 'sqlMode')
    );
  });

  it('should name the first option it does not take, in the order they were given', () => {
    const prepared = callWith(createOptions, {
      unsafe: {},
      sqlMode: {},
      timezone: 'Z',
    })();

    assert.throws(
      callWith(escapeId, 'app.users', prepared),
      unknownOption('sqlMode', 'unsafe')
    );
  });

  it('should take qualifiedNames prepared alone in escapeId, format, and escape, and reject a timezone beside it in escapeId', () => {
    const forNames = createOptions({ unsafe: { qualifiedNames: true } });
    const forQueries = createOptions({
      timezone: 'Z',
      unsafe: { qualifiedNames: true },
    });
    const name = escapeId('app.users', forNames);
    const bound = format('SELECT ?? FROM t', ['app.users'], forNames);
    const boundWithTimezone = format(
      'SELECT ?? FROM t WHERE at = ?',
      ['app.users', date],
      forQueries
    );
    const key = escape(
      expand({ 'app.id': 1 }, { columns: ['app.id'] }),
      forNames
    );
    const keyWithTimezone = escape(
      expand({ 'app.at': date }, { columns: ['app.at'] }),
      forQueries
    );

    assert.strictEqual(name, '`app`.`users`');
    assert.strictEqual(bound, 'SELECT `app`.`users` FROM t');
    assert.strictEqual(
      boundWithTimezone,
      "SELECT `app`.`users` FROM t WHERE at = '2026-01-02 03:04:05.000'"
    );
    assert.strictEqual(key, '`app`.`id` = 1');
    assert.strictEqual(
      keyWithTimezone,
      "`app`.`at` = '2026-01-02 03:04:05.000'"
    );
    assert.throws(
      callWith(escapeId, 'app.users', forQueries),
      unknownOption('timezone', 'unsafe')
    );
  });
});

describe('createOptions: later changes to the object passed in change nothing', () => {
  it('should keep the settings when the object passed in changes', () => {
    const sqlMode: SqlMode = { noBackslashEscapes: false };
    const unsafe = { expandObjects: true };
    const source: EscapeOptions = { sqlMode, timezone: 'Z', unsafe };
    const prepared = createOptions(source);

    sqlMode.noBackslashEscapes = true;
    source.timezone = '+02:00';
    unsafe.expandObjects = false;

    const text = escape("it's", prepared);
    const written = escape(date, prepared);
    const expanded = escape({ id: 1 }, prepared);
    const textFromItsSettings = escape("it's", { ...prepared });

    Reflect.deleteProperty(source, 'sqlMode');
    Reflect.deleteProperty(source, 'timezone');

    const textAfterRemoval = escape("it's", prepared);
    const writtenAfterRemoval = format('SELECT ?', [date], prepared);

    assert.strictEqual(text, "'it\\'s'");
    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
    assert.strictEqual(expanded, '`id` = 1');
    assert.strictEqual(textFromItsSettings, "'it\\'s'");
    assert.strictEqual(textAfterRemoval, "'it\\'s'");
    assert.strictEqual(writtenAfterRemoval, "SELECT '2026-01-02 03:04:05.000'");
  });

  it('should keep the settings when a getter of the object passed in would return something else', () => {
    let noBackslashEscapes = false;
    let timezone = 'Z';
    let qualifiedNames = true;
    const prepared = createOptions({
      get sqlMode() {
        return {
          get noBackslashEscapes() {
            return noBackslashEscapes;
          },
        };
      },
      get timezone() {
        return timezone;
      },
    });
    const preparedForNames = createOptions({
      get unsafe() {
        return { qualifiedNames };
      },
    });

    noBackslashEscapes = true;
    timezone = '+02:00';
    qualifiedNames = false;

    const text = escape("it's", prepared);
    const textFromItsSettings = escape("it's", { ...prepared });
    const written = format('SELECT ?', [date], prepared);
    const name = escapeId('app.users', preparedForNames);

    assert.strictEqual(text, "'it\\'s'");
    assert.strictEqual(textFromItsSettings, "'it\\'s'");
    assert.strictEqual(written, "SELECT '2026-01-02 03:04:05.000'");
    assert.strictEqual(name, '`app`.`users`');
  });
});

describe('createOptions: a prepared object cannot be changed', () => {
  const objectsHeldBy = (root: object): object[] => {
    const found = [root];

    for (let index = 0; index < found.length; index++)
      for (const key of Reflect.ownKeys(found[index]!)) {
        const value: unknown = Reflect.get(found[index]!, key);

        if (
          typeof value === 'object' &&
          value !== null &&
          !found.includes(value)
        )
          found.push(value);
      }

    return found;
  };

  it('should refuse every change to it and to every object it holds', () => {
    const prepared = createOptions({
      timezone: 'Z',
      sqlMode: { noBackslashEscapes: true },
      unsafe: { expandObjects: true },
    });
    const held = objectsHeldBy(prepared);
    const changes = held.flatMap((target) => [
      Reflect.set(target, 'expandObjects', true),
      Reflect.set(target, 'ansiQuotes', true),
      Reflect.setPrototypeOf(target, { timezone: '+02:00' }),
      ...Reflect.ownKeys(target).flatMap((key) => [
        Reflect.set(target, key, undefined),
        Reflect.defineProperty(target, key, { value: 0 }),
        Reflect.deleteProperty(target, key),
      ]),
    ]);
    const text = escape("it's", prepared);
    const written = escape(date, prepared);
    const expanded = escape({ id: 1 }, prepared);

    assert.strictEqual(changes.includes(true), false);
    assert.strictEqual(text, "'it''s'");
    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
    assert.strictEqual(expanded, '`id` = 1');
  });

  it('should type every setting as read-only, inside sqlMode too', () => {
    const prepared = createOptions({
      timezone: 'Z',
      sqlMode: { noBackslashEscapes: true },
    });

    outcomeOf(() => {
      // @ts-expect-error: testing a change to the timezone of a prepared object
      prepared.timezone = '+02:00';
    });
    outcomeOf(() => {
      // @ts-expect-error: testing a change inside the SQL mode of a prepared object
      prepared.sqlMode.noBackslashEscapes = false;
    });

    const text = escape("it's", prepared);
    const written = escape(date, prepared);

    assert.strictEqual(text, "'it''s'");
    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
  });
});

describe('createOptions: any object it did not return is read by its own settings', () => {
  const donor = createOptions({ timezone: 'Z' });
  const writtenAtItsOwnTimezone = "'2026-01-02 05:04:05.000'";

  // What the donor holds under the key, with each reference to the donor pointed at the lookalike instead
  const heldFor = (lookalike: object, key: symbol): unknown => {
    const value: unknown = Reflect.get(donor, key);

    if (typeof value !== 'object' || value === null) return value;

    return Object.fromEntries(
      Object.entries(value).map(([name, held]) => [
        name,
        held === donor ? lookalike : held,
      ])
    );
  };

  const forge = <Lookalike extends object>(
    lookalike: Lookalike,
    keys: readonly symbol[]
  ): Lookalike =>
    Object.defineProperties(
      lookalike,
      Object.fromEntries(
        keys.map((key) => [key, { value: heldFor(lookalike, key) }])
      )
    );

  const symbolsAskedForBy = (callee: Callee): symbol[] => {
    const asked: symbol[] = [];
    const spy = new Proxy(
      {},
      {
        get: (target, key) => {
          if (typeof key === 'symbol') asked.push(key);

          return Reflect.get(target, key);
        },
      }
    );

    callWith(callee, date, spy)();

    return asked;
  };

  const lookalikes = [
    {
      name: 'a lookalike given the symbols of a prepared object',
      lookalike: () =>
        forge({ timezone: '+02:00' }, Object.getOwnPropertySymbols(donor)),
    },
    {
      name: 'a lookalike given the symbols a proxy passed as options was asked for',
      lookalike: () => forge({ timezone: '+02:00' }, symbolsAskedForBy(escape)),
    },
    {
      name: 'a proxy that answers each symbol as a prepared object does',
      lookalike: () =>
        new Proxy(
          { timezone: '+02:00' },
          {
            get: (target, key, receiver: object) =>
              typeof key === 'symbol'
                ? heldFor(receiver, key)
                : Reflect.get(target, key),
          }
        ),
    },
    {
      name: 'a copy of every own property of a prepared object, with a timezone of its own',
      lookalike: () =>
        Object.defineProperties(
          {},
          {
            ...Object.getOwnPropertyDescriptors(donor),
            timezone: { value: '+02:00', enumerable: true },
          }
        ),
    },
    {
      name: 'an object that inherits from a prepared object',
      lookalike: () =>
        Object.defineProperty(Object.create(donor), 'timezone', {
          value: '+02:00',
          enumerable: true,
        }),
    },
  ];

  for (const { name, lookalike } of lookalikes)
    it(`should read ${name}`, () => {
      const written = escape(date, lookalike());

      assert.strictEqual(written, writtenAtItsOwnTimezone);
    });

  it('should write for the SQL mode that the settings of a lookalike name', () => {
    const lookalike = forge(
      { sqlMode: { noBackslashEscapes: true } },
      Object.getOwnPropertySymbols(donor)
    );
    const text = escape("it's", lookalike);

    assert.strictEqual(text, "'it''s'");
    assert.throws(
      callWith(format, "SELECT 'C:\\' AS dir, ? AS name", ["it's"], lookalike),
      ambiguousQuoteAt(11)
    );
  });

  it('should follow each change to a lookalike given the symbols of a prepared object', () => {
    const sqlMode = { noBackslashEscapes: false };
    const lookalike = forge({ sqlMode }, Object.getOwnPropertySymbols(donor));
    const before = escape("it's", lookalike);

    sqlMode.noBackslashEscapes = true;

    const after = escape("it's", lookalike);

    Reflect.set(lookalike, 'timezone', '+02:00');

    const written = escape(date, lookalike);

    assert.strictEqual(before, "'it\\'s'");
    assert.strictEqual(after, "'it''s'");
    assert.strictEqual(written, writtenAtItsOwnTimezone);
  });

  it('should read a spread copy by its own settings', () => {
    const copied = { ...donor, sqlMode: { noBackslashEscapes: true } };
    const text = escape("it's", copied);
    const written = escape(date, copied);

    assert.strictEqual(text, "'it''s'");
    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
  });
});

describe('createOptions: another copy of the package reads a prepared object as plain options', () => {
  // What another copy of the package returns for the same settings: the same frozen object, under symbols of its own
  const fromAnotherCopy = (prepared: object): object =>
    Object.freeze(
      Object.defineProperties(
        {},
        Object.fromEntries(
          Reflect.ownKeys(prepared).map((key) => [
            typeof key === 'symbol' ? Symbol(key.description) : key,
            Reflect.getOwnPropertyDescriptor(prepared, key)!,
          ])
        )
      )
    );

  for (const { name, callee, argumentLists } of functions)
    it(`should match the plain object in ${name}, for every combination of options`, () => {
      const plain = outcomesIn(callee, argumentLists, (options) => options);
      const foreign = outcomesIn(callee, argumentLists, (options) =>
        fromAnotherCopy(callWith(createOptions, options)())
      );

      assert.deepStrictEqual(foreign, plain);
    });

  it('should prepare again a prepared object of another copy', () => {
    const preparedAgain = createOptions(
      fromAnotherCopy(
        createOptions({ timezone: 'Z', sqlMode: { noBackslashEscapes: true } })
      )
    );
    const text = escape("it's", preparedAgain);
    const written = escape(date, preparedAgain);

    assert.strictEqual(text, "'it''s'");
    assert.strictEqual(written, "'2026-01-02 03:04:05.000'");
  });
});
