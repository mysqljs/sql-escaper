import type { SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { format as _format } from '../src/index.ts';

const format = (sql: string, values?: SqlValue) => _format(sql, values, false);

describe('Multi-statement: object expands after the nearest SET', () => {
  const queries = [
    {
      name: 'SET ? in a later statement preceded by SET @var (issue #26)',
      sql: 'SET @foo = 1; INSERT INTO bar SET ?',
      values: [{ foo: 'bar' }],
      expected: "SET @foo = 1; INSERT INTO bar SET `foo` = 'bar'",
    },
    {
      name: 'UPDATE SET ? when a prior statement sets a session variable',
      sql: 'SET @x = 1; UPDATE b SET ?',
      values: [{ active: true }],
      expected: 'SET @x = 1; UPDATE b SET `active` = true',
    },
    {
      name: 'the SET ? that follows a scalar kept in SET @var = ?',
      sql: 'SET @foo = ?; UPDATE t SET ?',
      values: [5, { name: 'x' }],
      expected: "SET @foo = 5; UPDATE t SET `name` = 'x'",
    },
    {
      name: 'both SET ? clauses interleaved with a session SET',
      sql: 'UPDATE a SET ?; SET @x = 1; UPDATE b SET ?',
      values: [{ a: 1 }, { b: 2 }],
      expected: 'UPDATE a SET `a` = 1; SET @x = 1; UPDATE b SET `b` = 2',
    },
    {
      name: 'two consecutive INSERT SET ? statements',
      sql: 'INSERT INTO a SET ?; INSERT INTO b SET ?',
      values: [{ x: 1 }, { y: 2 }],
      expected: 'INSERT INTO a SET `x` = 1; INSERT INTO b SET `y` = 2',
    },
    {
      name: 'SET ? after multiple prior session SET statements',
      sql: 'SET @a = 1; SET @b = 2; UPDATE t SET ?',
      values: [{ done: true }],
      expected: 'SET @a = 1; SET @b = 2; UPDATE t SET `done` = true',
    },
    {
      name: 'INSERT SET ? when a session SET @var assigns a keyword value',
      sql: 'set @isActive = true; insert into Branches set ?;',
      values: { id: 'abcdef123456', location: 'HQ' },
      expected:
        "set @isActive = true; insert into Branches set `id` = 'abcdef123456', `location` = 'HQ';",
    },
    {
      name: 'INSERT SET ? when a session SET @var follows it',
      sql: 'insert into Branches set ?; set @isActive = true;',
      values: { id: 'abcdef123456', location: 'HQ' },
      expected:
        "insert into Branches set `id` = 'abcdef123456', `location` = 'HQ'; set @isActive = true;",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should expand ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Multi-statement: object does NOT expand outside a SET clause', () => {
  const queries = [
    {
      name: 'an object in WHERE after a prior SET statement',
      sql: 'SET @x = 1; SELECT * FROM t WHERE id = ?',
      values: [{ id: 1 }],
      expected: "SET @x = 1; SELECT * FROM t WHERE id = '[object Object]'",
    },
    {
      name: 'the WHERE object of a statement after an expanded SET ?',
      sql: 'UPDATE a SET ?; SELECT * FROM b WHERE id = ?',
      values: [{ n: 1 }, { id: 2 }],
      expected:
        "UPDATE a SET `n` = 1; SELECT * FROM b WHERE id = '[object Object]'",
    },
    {
      name: 'an object in SELECT ? after prior session SETs',
      sql: 'SET @a = 1; SET @b = 2; SELECT ?',
      values: [{ x: 1 }],
      expected: "SET @a = 1; SET @b = 2; SELECT '[object Object]'",
    },
    {
      name: 'an object in WHERE of the same statement that owns SET',
      sql: 'UPDATE t SET a = 1 WHERE id = ?; SELECT 1',
      values: [{ id: 5 }],
      expected: "UPDATE t SET a = 1 WHERE id = '[object Object]'; SELECT 1",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should not expand ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Multi-statement: SET must be a real keyword', () => {
  const queries = [
    {
      name: 'a commented-out SET',
      sql: '/* SET fake */ UPDATE t SET ?',
      values: [{ a: 1 }],
      expected: '/* SET fake */ UPDATE t SET `a` = 1',
    },
    {
      name: 'SET inside a string literal of a prior statement',
      sql: "SELECT 'SET x = 1'; SELECT * FROM t WHERE id = ?",
      values: [{ id: 1 }],
      expected:
        "SELECT 'SET x = 1'; SELECT * FROM t WHERE id = '[object Object]'",
    },
    {
      name: 'a column named SET in an earlier statement',
      sql: 'SELECT * FROM t WHERE SET = 1; UPDATE u SET ?',
      values: [{ a: 1 }],
      expected: 'SELECT * FROM t WHERE SET = 1; UPDATE u SET `a` = 1',
    },
    {
      name: 'the SET inside OFFSET',
      sql: 'SELECT * FROM a LIMIT 10 OFFSET ?; UPDATE b SET ?',
      values: [5, { x: 1 }],
      expected: 'SELECT * FROM a LIMIT 10 OFFSET 5; UPDATE b SET `x` = 1',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should not read ${name} as a SET clause`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Multi-statement: ON DUPLICATE KEY UPDATE', () => {
  const queries = [
    {
      name: 'the object after ON DUPLICATE KEY UPDATE preceded by a session SET',
      sql: 'SET @x = 1; INSERT INTO t (a) VALUES (?) ON DUPLICATE KEY UPDATE ?',
      values: [1, { a: 2 }],
      expected:
        'SET @x = 1; INSERT INTO t (a) VALUES (1) ON DUPLICATE KEY UPDATE `a` = 2',
    },
    {
      name: 'a SET ? and a later ON DUPLICATE KEY UPDATE ?',
      sql: 'INSERT INTO a SET ?; INSERT INTO b (x) VALUES (?) ON DUPLICATE KEY UPDATE ?',
      values: [{ p: 1 }, 2, { q: 3 }],
      expected:
        'INSERT INTO a SET `p` = 1; INSERT INTO b (x) VALUES (2) ON DUPLICATE KEY UPDATE `q` = 3',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should expand ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Multi-statement: Map and Set follow the same rules', () => {
  const queries: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'a Map after the nearest SET, as key = value pairs',
      sql: 'SET @x = 1; UPDATE t SET ?',
      values: [
        new Map<string, number | string>([
          ['name', 'foo'],
          ['count', 7],
        ]),
      ],
      expected: "SET @x = 1; UPDATE t SET `name` = 'foo', `count` = 7",
    },
    {
      name: 'a Set in a later SET position, as a list',
      sql: 'SET @x = 1; UPDATE t SET ?',
      values: [new Set(['a', 'b'])],
      expected: "SET @x = 1; UPDATE t SET 'a', 'b'",
    },
    {
      name: 'a Map outside a SET clause after a prior SET, as one inert string',
      sql: 'SET @x = 1; SELECT * FROM t WHERE d = ?',
      values: [new Map([['x', 1]])],
      expected: "SET @x = 1; SELECT * FROM t WHERE d = '[object Map]'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Multi-statement: multiline queries', () => {
  it('should expand the SET ? clause across statements and lines', () => {
    const query = format(
      `SET @locale = ?;
       UPDATE users
       SET ?
       WHERE id = ?`,
      ['en', { name: 'foo', active: true }, 1]
    );

    assert.strictEqual(
      query,
      `SET @locale = 'en';
       UPDATE users
       SET \`name\` = 'foo', \`active\` = true
       WHERE id = 1`
    );
  });
});

describe('Multi-statement: values are inert and fully escaped', () => {
  const queries = [
    {
      name: 'a value containing SET',
      sql: 'SELECT ?, ?',
      values: ['garbage SET', { id: 1 }],
      expected: "SELECT 'garbage SET', '[object Object]'",
    },
    {
      name: 'a prior value that reads SET',
      sql: 'SELECT ?; INSERT INTO t SET ?',
      values: ['SET', { a: 1 }],
      expected: "SELECT 'SET'; INSERT INTO t SET `a` = 1",
    },
    {
      name: 'a SET keyword hidden in a prior string literal',
      sql: "SET @a = 'INSERT INTO x SET '; UPDATE t SET ?",
      values: [{ n: 'v' }],
      expected: "SET @a = 'INSERT INTO x SET '; UPDATE t SET `n` = 'v'",
    },
    {
      name: 'an injection payload in an expanded value',
      sql: 'SET @x = 1; UPDATE t SET ?',
      values: [{ name: "a'; DROP TABLE t; --" }],
      expected: "SET @x = 1; UPDATE t SET `name` = 'a\\'; DROP TABLE t; --'",
    },
    {
      name: 'a malicious key of an expanded object',
      sql: 'SET @a = 1; INSERT INTO t SET ?',
      values: [{ 'evil` = 1; DROP TABLE users -- ': 2 }],
      expected:
        'SET @a = 1; INSERT INTO t SET `evil`` = 1; DROP TABLE users -- ` = 2',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should keep ${name} inert`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});
