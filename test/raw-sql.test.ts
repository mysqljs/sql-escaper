import type { SqlValue } from '../src/index.ts';
import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import { escape, expand, format, raw } from '../src/index.ts';
import { sqlStringResultNotSql } from './__utils__/sqlStringResultNotSql.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

const positions: {
  name: string;
  write: (value: SqlValue) => string;
  around: (written: string) => string;
}[] = [
  {
    name: 'given to escape',
    write: (value) => escape(value),
    around: (written) => written,
  },
  {
    name: 'in a value position of format with expandObjects',
    write: (value) =>
      format('SELECT * FROM t WHERE a = ?', [value], {
        unsafe: { expandObjects: true },
      }),
    around: (written) => `SELECT * FROM t WHERE a = ${written}`,
  },
  {
    name: 'in a value position of format',
    write: (value) => format('SELECT * FROM t WHERE a = ?', [value]),
    around: (written) => `SELECT * FROM t WHERE a = ${written}`,
  },
  {
    name: 'in a list',
    write: (value) => format('SELECT * FROM t WHERE a IN (?)', [[1, value]]),
    around: (written) => `SELECT * FROM t WHERE a IN (1, ${written})`,
  },
  {
    name: 'as the value of an expanded object',
    write: (value) =>
      format('UPDATE t SET ?', [{ a: value }], {
        unsafe: { expandObjects: true },
      }),
    around: (written) => `UPDATE t SET \`a\` = ${written}`,
  },
  {
    name: 'as the value of an expanded Map',
    write: (value) =>
      format('UPDATE t SET ?', [new Map([['a', value]])], {
        unsafe: { expandObjects: true },
      }),
    around: (written) => `UPDATE t SET \`a\` = ${written}`,
  },
  {
    name: 'as the value of an expand mark',
    write: (value) =>
      format('SELECT * FROM t WHERE ?', [
        expand({ a: value }, { unsafe: { allColumns: true } }),
      ]),
    around: (written) => `SELECT * FROM t WHERE \`a\` = ${written}`,
  },
];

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
        { unsafe: { expandObjects: true } }
      ),
      'INSERT INTO logs (created_at) VALUES (NOW())'
    );
  });

  it('should stringify an object whose toSqlString is a string, as untrusted JSON delivers it', () => {
    assert.strictEqual(
      format(
        'INSERT INTO logs (created_at) VALUES (?)',
        [{ toSqlString: 'NOW()' }],
        { unsafe: { expandObjects: true } }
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
