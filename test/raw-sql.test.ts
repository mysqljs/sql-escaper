import type { EscapeOptions, SqlValue } from '../src/index.ts';
import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  arrayToList,
  escape,
  expand,
  format,
  objectToValues,
  raw,
} from '../src/index.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';
import { noTextToWrite } from './__utils__/noTextToWrite.ts';
import { sqlStringResultNotSql } from './__utils__/sqlStringResultNotSql.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

type Position = {
  name: string;
  write: (value: SqlValue) => string;
  around: (written: string) => string;
};

const sqlStrings = { unsafe: { toSqlString: true } };

const positionsUnder = (uses: { toSqlString?: true }): Position[] => {
  const options: EscapeOptions | undefined =
    uses.toSqlString === true ? { unsafe: uses } : undefined;
  const expanding: EscapeOptions = {
    unsafe: { expandObjects: true, ...uses },
  };

  return [
    {
      name: 'given to escape',
      write: (value) => escape(value, options),
      around: (written) => written,
    },
    {
      name: 'in a value position of format with expandObjects',
      write: (value) =>
        format('SELECT * FROM t WHERE a = ?', [value], expanding),
      around: (written) => `SELECT * FROM t WHERE a = ${written}`,
    },
    {
      name: 'in a value position of format',
      write: (value) => format('SELECT * FROM t WHERE a = ?', [value], options),
      around: (written) => `SELECT * FROM t WHERE a = ${written}`,
    },
    {
      name: 'in a list',
      write: (value) =>
        format('SELECT * FROM t WHERE a IN (?)', [[1, value]], options),
      around: (written) => `SELECT * FROM t WHERE a IN (1, ${written})`,
    },
    {
      name: 'as the value of an expanded object',
      write: (value) => format('UPDATE t SET ?', [{ a: value }], expanding),
      around: (written) => `UPDATE t SET \`a\` = ${written}`,
    },
    {
      name: 'as the value of an expanded Map',
      write: (value) =>
        format('UPDATE t SET ?', [new Map([['a', value]])], expanding),
      around: (written) => `UPDATE t SET \`a\` = ${written}`,
    },
    {
      name: 'as the value of an expand mark',
      write: (value) =>
        format(
          'SELECT * FROM t WHERE ?',
          [expand({ a: value }, { unsafe: { allColumns: true } })],
          options
        ),
      around: (written) => `SELECT * FROM t WHERE \`a\` = ${written}`,
    },
  ];
};

const positions = positionsUnder({ toSqlString: true });
const defaultPositions = positionsUnder({});

const returning = (result: unknown): SqlValue => ({
  toSqlString: () => result,
});

describe('Raw SQL: the passthrough stays narrow', () => {
  it('should emit a developer raw() fragment verbatim', () => {
    assert.strictEqual(escape(raw('NOW()')), 'NOW()');
  });

  it('should emit verbatim only for a real toSqlString function', () => {
    assert.strictEqual(
      format(
        'INSERT INTO logs (created_at) VALUES (?)',
        [{ toSqlString: () => 'NOW()' }],
        { unsafe: { expandObjects: true, toSqlString: true } }
      ),
      'INSERT INTO logs (created_at) VALUES (NOW())'
    );
  });

  it('should stringify an object whose toSqlString is a string, as untrusted JSON delivers it', () => {
    assert.strictEqual(
      format(
        'INSERT INTO logs (created_at) VALUES (?)',
        [{ toSqlString: 'NOW()' }],
        { unsafe: { expandObjects: true, toSqlString: true } }
      ),
      "INSERT INTO logs (created_at) VALUES ('[object Object]')"
    );
  });
});

describe('Raw SQL: a toSqlString result that cannot be written as SQL throws a TypeError, wherever it is written', () => {
  const ownError = new RangeError("the object's own code failed");
  const results: { name: string; result: unknown }[] = [
    { name: 'undefined', result: undefined },
    { name: 'NaN', result: Number.NaN },
    { name: 'Infinity', result: Number.POSITIVE_INFINITY },
    { name: '-Infinity', result: Number.NEGATIVE_INFINITY },
    { name: 'a plain object', result: { sql: 'NOW()' } },
    { name: 'another raw value', result: raw('NOW()') },
    {
      name: 'the Promise of an async toSqlString',
      result: Promise.resolve('NOW()'),
    },
    { name: 'a Symbol', result: Symbol('NOW()') },
    { name: 'a function', result: () => 'NOW()' },
    { name: 'a Date', result: new Date(Date.UTC(2026, 11, 2)) },
    { name: 'an invalid Date', result: new Date(Number.NaN) },
    { name: 'a Temporal', result: Temporal.PlainDate.from('2026-12-02') },
    ...withoutStringForm.map(({ name, value }) => ({ name, result: value })),
  ];
  const ownFailures = [
    {
      name: 'toSqlString',
      value: {
        toSqlString: (): string => {
          throw ownError;
        },
      },
    },
    {
      name: 'toString of the object toSqlString returned',
      value: returning({
        toString: (): string => {
          throw ownError;
        },
      }),
    },
  ];

  for (const { name: position, write } of positions)
    for (const { name, result } of results)
      it(`should throw for ${name} ${position}`, () => {
        assert.throws(() => write(returning(result)), sqlStringResultNotSql);
      });

  for (const { name: position, write } of positions)
    for (const { name, value } of ownFailures)
      it(`should pass on the error thrown by the developer's own ${name} ${position} unchanged`, () => {
        assert.throws(
          () => write(value),
          (error) => error === ownError
        );
      });
});

describe('Raw SQL: a toSqlString result that SQL reads as written stays as it is', () => {
  const results: { name: string; value: SqlValue; written: string }[] = [
    { name: 'raw SQL', value: raw('NOW()'), written: 'NOW()' },
    { name: 'a string', value: returning('@total'), written: '@total' },
    { name: 'an empty string', value: returning(''), written: '' },
    { name: 'a number', value: returning(42), written: '42' },
    { name: 'a boolean', value: returning(true), written: 'true' },
    { name: 'a bigint', value: returning(10n), written: '10' },
    { name: 'null', value: returning(null), written: 'null' },
    { name: 'an array', value: returning([1, 2]), written: '1,2' },
    {
      name: 'an object with its own toString',
      value: returning({ toString: () => 'NOW()' }),
      written: 'NOW()',
    },
  ];

  for (const { name: position, write, around } of positions)
    for (const { name, value, written } of results)
      it(`should write ${name} ${position} as it is`, () => {
        assert.strictEqual(write(value), around(written));
      });
});

describe('Raw SQL: only a value raw() created is written as SQL', () => {
  const rawValues: { name: string; value: SqlValue; written: string }[] = [
    { name: 'raw SQL', value: raw('NOW()'), written: 'NOW()' },
    { name: 'empty raw SQL', value: raw(''), written: '' },
    {
      name: 'raw SQL whose toSqlString was replaced',
      value: Object.assign(raw('NOW()'), { toSqlString: () => 'CURDATE()' }),
      written: 'NOW()',
    },
    {
      name: 'raw SQL another copy of the package created',
      value: { [Symbol.for('sql-escaper.raw')]: 'NOW()' },
      written: 'NOW()',
    },
  ];
  const otherObjects: { name: string; value: SqlValue; written: string }[] = [
    {
      name: 'an object with a toSqlString method',
      value: { toSqlString: () => 'NOW()' },
      written: "'[object Object]'",
    },
    {
      name: 'an object with a toSqlString method and its own toString',
      value: { toSqlString: () => 'NOW()', toString: () => 'noon' },
      written: "'noon'",
    },
    {
      name: 'an object whose toSqlString method throws',
      value: {
        toSqlString: (): string => {
          throw new RangeError('toSqlString is never called');
        },
      },
      written: "'[object Object]'",
    },
    {
      name: 'an object that inherits a toSqlString method',
      value: Object.create({ toSqlString: () => 'POINT(1, 2)' }),
      written: "'[object Object]'",
    },
  ];

  for (const { name: position, write, around } of defaultPositions)
    for (const { name, value, written } of rawValues)
      it(`should write ${name} ${position} as it is`, () => {
        assert.strictEqual(write(value), around(written));
      });

  for (const { name: position, write, around } of positions)
    for (const { name, value, written } of rawValues)
      it(`should write ${name} ${position} with toSqlString as it is`, () => {
        assert.strictEqual(write(value), around(written));
      });

  for (const { name: position, write, around } of defaultPositions)
    for (const { name, value, written } of otherObjects)
      it(`should write ${name} ${position} as any other object`, () => {
        assert.strictEqual(write(value), around(written));
      });

  it('should write an object with a toSqlString method in arrayToList and objectToValues as any other object', () => {
    const value = { toSqlString: () => 'NOW()' };
    const listed = arrayToList([1, value]);
    const assigned = objectToValues({ at: value });
    const listedRaw = arrayToList([1, raw(value.toSqlString())]);
    const assignedRaw = objectToValues({ at: raw(value.toSqlString()) });

    assert.strictEqual(listed, "1, '[object Object]'");
    assert.strictEqual(assigned, "`at` = '[object Object]'");
    assert.strictEqual(listedRaw, '1, NOW()');
    assert.strictEqual(assignedRaw, '`at` = NOW()');
  });

  it('should expand an object with a toSqlString method marked with expand, as any other object', () => {
    const value = { id: 1, toSqlString: () => 'NOW()' };
    const marked = expand(value, { columns: ['id'] });
    const escaped = escape(marked);
    const formatted = format('UPDATE t SET ?', [marked]);

    assert.strictEqual(escaped, '`id` = 1');
    assert.strictEqual(formatted, 'UPDATE t SET `id` = 1');
  });
});

describe('Raw SQL: in a SET clause, an object with a toSqlString method follows the rules of any other object', () => {
  const value = { note: 'kept', toSqlString: () => 'note = NOW()' };

  it('should throw for it without expandObjects, pointing to expand', () => {
    assert.throws(() => format('UPDATE t SET ?', [value]), unmarkedObjectToSet);
  });

  it('should expand its own keys with expandObjects, leaving the method out', () => {
    const actual = format('UPDATE t SET ?', [value], {
      unsafe: { expandObjects: true },
    });

    assert.strictEqual(actual, "UPDATE t SET `note` = 'kept'");
  });

  it('should throw for one with no key but the method with expandObjects, as it has no column to set', () => {
    assert.throws(
      () =>
        format('UPDATE t SET ?', [{ toSqlString: () => 'note = NOW()' }], {
          unsafe: { expandObjects: true },
        }),
      noColumnToSet
    );
  });

  it('should write the SQL the method returns with toSqlString, with or without expandObjects', () => {
    const alone = format('UPDATE t SET ?', [value], sqlStrings);
    const expanding = format('UPDATE t SET ?', [value], {
      unsafe: { expandObjects: true, toSqlString: true },
    });

    assert.strictEqual(alone, 'UPDATE t SET note = NOW()');
    assert.strictEqual(expanding, 'UPDATE t SET note = NOW()');
  });
});

describe('Raw SQL: the mark of a raw value cannot be forged by JSON', () => {
  const parsed = [
    '{"toSqlString":"NOW()"}',
    '{"sql-escaper.raw":"NOW()"}',
    '{"Symbol(sql-escaper.raw)":"NOW()"}',
    '{"__proto__":{"toSqlString":"NOW()"}}',
  ];

  for (const { name: position, write, around } of defaultPositions)
    for (const text of parsed)
      it(`should write JSON.parse('${text}') ${position} as a quoted string`, () => {
        assert.strictEqual(
          write(JSON.parse(text)),
          around("'[object Object]'")
        );
      });

  for (const { name: position, write, around } of positions)
    for (const text of parsed)
      it(`should write JSON.parse('${text}') ${position} with toSqlString as a quoted string`, () => {
        assert.strictEqual(
          write(JSON.parse(text)),
          around("'[object Object]'")
        );
      });

  it('should write an object whose mark is not a string as any other object', () => {
    const marked = { [Symbol.for('sql-escaper.raw')]: 1 };
    const actual = escape(marked);

    assert.strictEqual(actual, "'[object Object]'");
  });
});

describe('Raw SQL: the mark of a raw value cannot be forged by a Proxy or a prototype', () => {
  const mark = Symbol.for('sql-escaper.raw');
  const under = [
    { uses: '', positions: defaultPositions },
    { uses: ' with toSqlString', positions },
  ];
  const textlessProxies: {
    name: string;
    value: () => SqlValue;
    error: { name: string; message?: string };
  }[] = [
    {
      name: 'a Proxy whose get trap answers every key with its name',
      value: () => new Proxy({}, { get: (_target, key) => String(key) }),
      error: noTextToWrite,
    },
    {
      name: 'a Proxy whose get trap answers a missing key with an empty string',
      value: () =>
        new Proxy(
          { name: 'Ana' },
          {
            get: (target, key) =>
              Reflect.has(target, key) ? Reflect.get(target, key) : '',
          }
        ),
      error: { name: 'TypeError' },
    },
  ];
  const answeringMark = (): SqlValue =>
    new Proxy(
      {},
      {
        get: (target, key) =>
          key === mark ? 'NOW()' : Reflect.get(target, key),
      }
    );

  for (const { uses, positions: written } of under)
    for (const { name: position, write, around } of written) {
      for (const { name, value, error } of textlessProxies)
        it(`should throw for ${name} ${position}${uses}, as for any object that cannot become text`, () => {
          assert.throws(() => write(value()), error);
        });

      it(`should write a Proxy whose get trap answers the mark ${position}${uses} as any other object`, () => {
        assert.strictEqual(write(answeringMark()), around("'[object Object]'"));
      });

      it(`should write a Proxy around raw SQL ${position}${uses} as the raw SQL`, () => {
        assert.strictEqual(write(new Proxy(raw('NOW()'), {})), around('NOW()'));
      });

      it(`should never call a getter for the mark that an object inherits ${position}${uses}`, () => {
        let calls = 0;
        const prototype = Object.defineProperty({}, mark, {
          get: () => {
            calls++;

            return 'NOW()';
          },
        });
        const actual = write(Object.create(prototype));

        assert.strictEqual(actual, around("'[object Object]'"));
        assert.strictEqual(calls, 0);
      });
    }
});

describe('Raw SQL: what Object.prototype holds never makes a value raw', () => {
  const values: { name: string; value: () => SqlValue }[] = [
    { name: 'a plain object', value: () => ({ id: 1 }) },
    { name: 'an object parsed from JSON', value: () => JSON.parse('{"id":1}') },
    {
      name: 'an object with its own toString',
      value: () => ({ toString: () => 'noon' }),
    },
    { name: 'a Map', value: () => new Map([['id', 1]]) },
    { name: 'raw SQL', value: () => raw('NOW()') },
  ];
  const prototypeChanges: { name: string; key: PropertyKey; held: unknown }[] =
    [
      {
        name: 'a function on Object.prototype.toSqlString',
        key: 'toSqlString',
        held: () => 'CURDATE()',
      },
      {
        name: 'the mark of a raw value on Object.prototype',
        key: Symbol.for('sql-escaper.raw'),
        held: 'CURDATE()',
      },
      {
        name: 'the name of the mark as a string key of Object.prototype',
        key: 'sql-escaper.raw',
        held: 'CURDATE()',
      },
    ];

  const outcomeOf = (write: () => string): string => {
    try {
      return write();
    } catch (error) {
      return error instanceof Error ? `${error.name}: ${error.message}` : '';
    }
  };

  const writtenWith = (
    key: PropertyKey,
    held: unknown,
    write: () => string
  ): string => {
    // biome-ignore lint/nursery/noExtendNative: testing what a property set on Object.prototype changes, removed right after the call
    Object.defineProperty(Object.prototype, key, {
      value: held,
      configurable: true,
      enumerable: true,
      writable: true,
    });

    try {
      return outcomeOf(write);
    } finally {
      Reflect.deleteProperty(Object.prototype, key);
    }
  };

  for (const { name: change, key, held } of prototypeChanges)
    for (const { name: position, write } of defaultPositions)
      for (const { name, value } of values)
        it(`should write ${name} ${position} with ${change} as without it`, () => {
          const changed = writtenWith(key, held, () => write(value()));
          const clean = outcomeOf(() => write(value()));

          assert.strictEqual(changed, clean);
        });

  it('should write the SQL a function on Object.prototype.toSqlString returns for a plain object with toSqlString, as 1.x did', () => {
    const changed = writtenWith(
      'toSqlString',
      () => 'CURDATE()',
      () => format('SELECT * FROM t WHERE a = ?', [{ id: 1 }], sqlStrings)
    );

    assert.strictEqual(changed, 'SELECT * FROM t WHERE a = CURDATE()');
  });

  it('should write raw SQL as it is with toSqlString and a function on Object.prototype.toSqlString', () => {
    const changed = writtenWith(
      'toSqlString',
      () => 'CURDATE()',
      () => format('SELECT * FROM t WHERE a = ?', [raw('NOW()')], sqlStrings)
    );

    assert.strictEqual(changed, 'SELECT * FROM t WHERE a = NOW()');
  });
});

describe('Raw SQL: with toSqlString, the method receives only the SQL mode of the call', () => {
  const calls: {
    name: string;
    options: EscapeOptions;
    received: unknown[];
  }[] = [
    {
      name: 'no SQL mode and a timezone',
      options: { timezone: 'Z', unsafe: { toSqlString: true } },
      received: [undefined],
    },
    {
      name: 'noBackslashEscapes',
      options: {
        sqlMode: { noBackslashEscapes: true },
        unsafe: { toSqlString: true },
      },
      received: [{ ansiQuotes: false, noBackslashEscapes: true }],
    },
    {
      name: 'ansiQuotes',
      options: {
        timezone: '+02:00',
        sqlMode: { ansiQuotes: true },
        unsafe: { toSqlString: true },
      },
      received: [{ ansiQuotes: true, noBackslashEscapes: false }],
    },
  ];

  for (const { name, options, received } of calls)
    it(`should give the method its SQL mode with ${name}`, () => {
      const argumentLists: unknown[][] = [];
      const value = {
        toSqlString: (...args: unknown[]) => {
          argumentLists.push(args);

          return 'NOW()';
        },
      };

      format('SELECT ?', [value], options);
      escape(value, options);

      assert.deepStrictEqual(argumentLists, [received, received]);
    });
});
