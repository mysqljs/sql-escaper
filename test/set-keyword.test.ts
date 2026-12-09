import type { EscapeOptions, SqlValue } from '../src/index.ts';
import { Buffer } from 'node:buffer';
import { assert, describe, it } from 'poku';
import { format } from './__utils__/format.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };

describe('SET keyword: a SET that is part of a name opens no assignment list', () => {
  const queries: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'a list after a column named set qualified by its table',
      sql: 'SELECT u.set, ? FROM u',
      values: [[1, 2]],
      expected: 'SELECT u.set, 1, 2 FROM u',
    },
    {
      name: 'a list after a table named set qualifying its column',
      sql: 'SELECT set.a, ? FROM `set`',
      values: [[1, 2]],
      expected: 'SELECT set.a, 1, 2 FROM `set`',
    },
    {
      name: 'a buffer after a user variable named set',
      sql: 'SELECT @set, ? FROM u',
      values: [Buffer.from('ab')],
      expected: "SELECT @set, X'6162' FROM u",
    },
    {
      name: 'an unmarked object after a column named set',
      sql: 'SELECT u.set, ? FROM u',
      values: [{ b: 1 }],
      expected: "SELECT u.set, '[object Object]' FROM u",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name} as a value`, () => {
      const byDefault = format(sql, values);
      const withExpandObjects = format(sql, values, expandObjects);

      assert.strictEqual(byDefault, expected);
      assert.strictEqual(withExpandObjects, expected);
    });

  it('should read the clause on past a column named set inside a subquery', () => {
    const sql =
      'UPDATE t SET a = (SELECT u.set FROM u LIMIT 1), ? WHERE id = 1';
    const expanded = format(sql, [{ b: 1 }], expandObjects);

    assert.throws(() => format(sql, [[1, 2]]), listBufferOrDateToSet);
    assert.throws(() => format(sql, [{ b: 1 }]), unmarkedObjectToSet);
    assert.strictEqual(
      expanded,
      'UPDATE t SET a = (SELECT u.set FROM u LIMIT 1), `b` = 1 WHERE id = 1'
    );
  });

  it('should read set before a dot and a quoted name as the keyword', () => {
    const named = format('SELECT set.a, ? FROM `set`', [[1, 2]]);

    assert.strictEqual(named, 'SELECT set.a, 1, 2 FROM `set`');
    assert.throws(
      () => format('SELECT set.`a`, ? FROM `set`', [[1, 2]]),
      listBufferOrDateToSet
    );
  });
});

describe('SET keyword: CHARACTER SET and CHAR SET open no assignment list', () => {
  const queries: { name: string; sql: string; expected: string }[] = [
    {
      name: 'a SET CHARACTER SET statement',
      sql: 'SET CHARACTER SET ?',
      expected: "SET CHARACTER SET 'utf8mb4'",
    },
    {
      name: 'a comment between CHARACTER and SET',
      sql: 'SET CHARACTER /* the charset */ SET ?',
      expected: "SET CHARACTER /* the charset */ SET 'utf8mb4'",
    },
    {
      name: 'a table option',
      sql: 'ALTER TABLE t CHARACTER SET ?',
      expected: "ALTER TABLE t CHARACTER SET 'utf8mb4'",
    },
    {
      name: 'a table option written as CHAR SET',
      sql: 'ALTER TABLE t CHAR SET ?',
      expected: "ALTER TABLE t CHAR SET 'utf8mb4'",
    },
  ];

  for (const { name, sql, expected } of queries)
    it(`should write a list of one charset name after ${name}`, () => {
      const byDefault = format(sql, [['utf8mb4']]);
      const withExpandObjects = format(sql, [['utf8mb4']], expandObjects);

      assert.strictEqual(byDefault, expected);
      assert.strictEqual(withExpandObjects, expected);
    });

  it('should read the clause on past CHARACTER SET inside a CAST', () => {
    const sql =
      'UPDATE t SET c = CAST(? AS CHAR CHARACTER SET utf8mb4), ? WHERE id = 1';
    const expanded = format(sql, ['x', { b: 1 }], expandObjects);

    assert.throws(() => format(sql, ['x', [1, 2]]), listBufferOrDateToSet);
    assert.strictEqual(
      expanded,
      "UPDATE t SET c = CAST('x' AS CHAR CHARACTER SET utf8mb4), `b` = 1 WHERE id = 1"
    );
  });
});
