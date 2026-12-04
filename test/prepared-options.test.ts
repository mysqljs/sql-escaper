import type { EscapeOptions, SqlMode } from '../src/index.ts';
import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  arrayToList,
  createOptions,
  dateToString,
  escape,
  escapeId,
  format,
  objectToValues,
  temporalToString,
  toPositional,
} from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';

type Callee = (...args: never[]) => unknown;

type Outcome =
  | { readonly written: unknown }
  | { readonly thrown: string; readonly message: string };

const date = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const instant = Temporal.Instant.from('2026-01-02T03:04:05Z');
const valueOptions = 'stringifyObjects, timezone, sqlMode, and unsafe';
const allOptions =
  'stringifyObjects, timezone, sqlMode, unsafe, and forbidQualified';
const choices: Readonly<Record<string, readonly unknown[]>> = {
  stringifyObjects: [false, true],
  timezone: ['local', 'Z', '-05:30'],
  sqlMode: [
    {},
    { ansiQuotes: true },
    { noBackslashEscapes: true },
    { ansiQuotes: true, noBackslashEscapes: true },
    { ansiQuotes: false, noBackslashEscapes: undefined },
  ],
  unsafe: [{}],
  forbidQualified: [false, true],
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
    ],
  },
  {
    name: 'escape',
    callee: escape,
    argumentLists: [[{ id: 1 }], ["it's\\"], [date]],
  },
  { name: 'escapeId', callee: escapeId, argumentLists: [['app.users']] },
  {
    name: 'toPositional',
    callee: toPositional,
    argumentLists: [
      ['SELECT "dir\\" FROM t WHERE id = :id', { id: 1 }],
      ['SELECT 1', {}],
    ],
  },
  {
    name: 'arrayToList',
    callee: arrayToList,
    argumentLists: [[[date, "it's"]]],
  },
  {
    name: 'objectToValues',
    callee: objectToValues,
    argumentLists: [[{ at: date, note: "it's" }]],
  },
  { name: 'dateToString', callee: dateToString, argumentLists: [[date]] },
  {
    name: 'temporalToString',
    callee: temporalToString,
    argumentLists: [[instant]],
  },
];

const callWith =
  (callee: Callee, ...args: unknown[]) =>
  () =>
    Reflect.apply(callee, undefined, args);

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
    argumentLists.map((args) =>
      outcomeOf(() => callWith(callee, ...args, optionsOf(options))())
    )
  );

const unknownOption = (name: string, options: string) => ({
  name: 'TypeError',
  message: `${name} is not an option: the options are ${options}`,
});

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
      error: unknownOption('timezon', allOptions),
    },
    {
      name: 'an own __proto__ option',
      options: JSON.parse('{ "__proto__": { "timezone": "Z" } }'),
      error: unknownOption('__proto__', allOptions),
    },
    {
      name: 'a SQL mode given where the options go',
      options: { noBackslashEscapes: true },
      error: {
        name: 'TypeError',
        message:
          'noBackslashEscapes is not an option: set it inside sqlMode, such as { sqlMode: { noBackslashEscapes: true } }, as the migration guide shows: https://github.com/mysqljs/sql-escaper/blob/main/MIGRATION.md',
      },
    },
    {
      name: 'an own __proto__ SQL mode',
      options: {
        sqlMode: JSON.parse('{ "__proto__": { "noBackslashEscapes": true } }'),
      },
      error: {
        name: 'TypeError',
        message:
          'sqlMode.__proto__ is not a SQL mode: the SQL modes are ansiQuotes and noBackslashEscapes',
      },
    },
    {
      name: 'a SQL mode that refers to itself',
      options: (() => {
        const sqlMode: Record<string, unknown> = {};

        sqlMode.sqlMode = sqlMode;

        return { sqlMode };
      })(),
      error: {
        name: 'TypeError',
        message:
          'sqlMode.sqlMode is not a SQL mode: the SQL modes are ansiQuotes and noBackslashEscapes',
      },
    },
    {
      name: 'a name inside unsafe',
      options: { unsafe: { expandObjects: true } },
      error: {
        name: 'TypeError',
        message:
          'unsafe.expandObjects is not an unsafe use: there is none to turn on, so leave unsafe out',
      },
    },
    {
      name: 'a number as stringifyObjects',
      options: { stringifyObjects: 1 },
      error: {
        name: 'TypeError',
        message: 'stringifyObjects must be a boolean, received number',
      },
    },
    {
      name: 'a string as forbidQualified',
      options: { forbidQualified: 'yes' },
      error: {
        name: 'TypeError',
        message: 'forbidQualified must be a boolean, received string',
      },
    },
    {
      name: 'a date as the timezone',
      options: { timezone: new Date(0) },
      error: {
        name: 'TypeError',
        message:
          "timezone must be a string such as 'local', 'Z', or '+02:00', received object",
      },
    },
  ];
  const notObjects = [
    { value: 'Z', received: 'string' },
    { value: true, received: 'boolean' },
    { value: null, received: 'null' },
    { value: [], received: 'array' },
  ];

  for (const { name, options, error } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(callWith(createOptions, options), error);
    });

  for (const { value, received } of notObjects)
    it(`should reject ${received} as the options`, () => {
      assert.throws(callWith(createOptions, value), {
        name: 'TypeError',
        message: `argument options must be an object, received ${received}`,
      });
    });

  it('should reject an invalid setting that a call would not read', () => {
    const options = { sqlMode: { noBackslashEscapes: 1 } };
    const formatted = callWith(format, 'SELECT 1', [], options)();
    const converted = callWith(toPositional, 'SELECT 1', {}, options)();

    assert.strictEqual(formatted, 'SELECT 1');
    assert.deepStrictEqual(converted, { sql: 'SELECT 1', values: [] });
    assert.throws(callWith(createOptions, options), {
      name: 'TypeError',
      message: 'sqlMode.noBackslashEscapes must be a boolean, received number',
    });
  });

  it('should prepare no options as writing without options', () => {
    const prepared = createOptions();
    const text = escape("it's", prepared);
    const name = escapeId('app.users', prepared);

    assert.strictEqual(text, "'it\\'s'");
    assert.strictEqual(name, '`app`.`users`');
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
      unknownOption('timezone', 'forbidQualified')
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
      callWith(arrayToList, [date], createOptions({ stringifyObjects: true })),
      unknownOption('stringifyObjects', 'timezone and sqlMode')
    );
    assert.throws(
      callWith(escape, date, createOptions({ forbidQualified: true })),
      unknownOption('forbidQualified', valueOptions)
    );
  });

  it('should name the first option it does not take, in the order they were given', () => {
    const prepared = createOptions({
      timezone: 'Z',
      unsafe: {},
      stringifyObjects: true,
    });

    assert.throws(
      callWith(arrayToList, [date], prepared),
      unknownOption('unsafe', 'timezone and sqlMode')
    );
  });

  it('should prepare forbidQualified apart from the options of the other functions', () => {
    const settings = { timezone: 'Z', forbidQualified: true };
    // @ts-expect-error: testing forbidQualified prepared with the options of escape
    const prepared = createOptions(settings);

    assert.throws(
      callWith(escape, date, prepared),
      unknownOption('forbidQualified', valueOptions)
    );
    assert.throws(
      callWith(escapeId, 'app.users', prepared),
      unknownOption('timezone', 'forbidQualified')
    );
  });
});

describe('createOptions: later changes to the object passed in change nothing', () => {
  it('should keep the settings when the object passed in changes', () => {
    const sqlMode: SqlMode = { noBackslashEscapes: false };
    const source: EscapeOptions = { sqlMode, timezone: 'Z' };
    const prepared = createOptions(source);

    sqlMode.noBackslashEscapes = true;
    source.timezone = '+02:00';
    source.stringifyObjects = true;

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
    let forbidQualified = false;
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
      get forbidQualified() {
        return forbidQualified;
      },
    });

    noBackslashEscapes = true;
    timezone = '+02:00';
    forbidQualified = true;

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
      unsafe: {},
    });
    const held = objectsHeldBy(prepared);
    const changes = held.flatMap((target) => [
      Reflect.set(target, 'stringifyObjects', true),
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
