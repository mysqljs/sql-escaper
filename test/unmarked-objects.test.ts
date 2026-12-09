import type { ExpandOptions, SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { expand, raw } from '../src/index.ts';
import { format } from './__utils__/format.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';

class Price {
  amount = 1.5;

  toString(): string {
    return this.amount.toFixed(2);
  }
}

const price: { amount: number } = new Price();
const allColumns: ExpandOptions = { unsafe: { allColumns: true } };

describe('Unmarked objects: an object bound where a value is expected stays one quoted string', () => {
  it('should not generate a SQL fragment for object { email: 1 }', () => {
    const query = format('SELECT * FROM users WHERE email = ?', [{ email: 1 }]);

    assert.strictEqual(
      query,
      "SELECT * FROM users WHERE email = '[object Object]'"
    );
  });

  it('should not alter the query structure for object { email: 1 }', () => {
    const query = format(
      'SELECT * FROM users WHERE email = ? AND password = ?',
      [{ email: 1 }, 'user1_pass']
    );

    assert.strictEqual(
      query,
      "SELECT * FROM users WHERE email = '[object Object]' AND password = 'user1_pass'"
    );
  });

  it('should not generate a SQL fragment for object { id: true }', () => {
    const query = format('DELETE FROM users WHERE id = ?', [{ id: true }]);

    assert.strictEqual(query, "DELETE FROM users WHERE id = '[object Object]'");
  });
});

describe('Unmarked objects: an object not marked to expand is refused where format expects an assignment list', () => {
  const assignmentLists: {
    name: string;
    sql: string;
    values: (value: SqlValue) => SqlValue[];
  }[] = [
    {
      name: 'an UPDATE SET clause',
      sql: 'UPDATE users SET ?',
      values: (value) => [value],
    },
    {
      name: 'a SET clause with no space before the placeholder',
      sql: 'UPDATE users SET?',
      values: (value) => [value],
    },
    {
      name: 'an UPDATE SET clause split across lines',
      sql: `UPDATE users
       SET ?
       WHERE id = 1`,
      values: (value) => [value],
    },
    {
      name: 'an INSERT SET clause',
      sql: 'INSERT INTO users SET ?',
      values: (value) => [value],
    },
    {
      name: 'a SET clause after another assignment',
      sql: 'UPDATE users SET name = ?, ?',
      values: (value) => ['foo', value],
    },
    {
      name: 'a SET clause after a column whose name starts with ORDER',
      sql: 'UPDATE users SET order_id = ?, ?',
      values: (value) => [1, value],
    },
    {
      name: 'a SET clause after a marked object',
      sql: 'UPDATE users SET ?, ?',
      values: (value) => [expand({ name: 'foo' }, allColumns), value],
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (name, email) VALUES (?, ?) ON DUPLICATE KEY UPDATE ?',
      values: (value) => ['foo', 'bar@test.com', value],
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause after another assignment',
      sql: 'INSERT INTO users (name) VALUES (?) ON DUPLICATE KEY UPDATE name = VALUES(name), ?',
      values: (value) => ['foo', value],
    },
    {
      name: 'a session SET statement',
      sql: 'SET ?',
      values: (value) => [value],
    },
  ];
  const unmarked = [
    { name: 'an object', value: { name: 'foo', email: 'bar@test.com' } },
    { name: 'a Map', value: new Map([['role', 'admin']]) },
    { name: 'a class instance with its own toString', value: price },
    {
      name: 'an object without a prototype',
      value: withoutPrototype({ id: 1 }),
    },
  ];

  for (const { name: list, sql, values } of assignmentLists)
    for (const { name, value } of unmarked)
      it(`should refuse ${name} in ${list}, which as a string sets no column`, () => {
        assert.throws(() => format(sql, values(value)), unmarkedObjectToSet);
      });

  it('should refuse an object the same with expandObjects set to false', () => {
    assert.throws(
      () =>
        format('UPDATE users SET ?', [{ name: 'foo' }], {
          unsafe: { expandObjects: false },
        }),
      unmarkedObjectToSet
    );
  });
});

describe('Unmarked objects: a marked object or raw SQL keeps its text where format expects an assignment list', () => {
  const queries = [
    {
      name: 'an object marked with expand in an UPDATE SET clause',
      sql: 'UPDATE users SET ?',
      values: [expand({ name: 'foo' }, allColumns)],
      expected: "UPDATE users SET `name` = 'foo'",
    },
    {
      name: 'a Map marked with expand in an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
      values: [expand(new Map([['role', 'admin']]), allColumns)],
      expected:
        "INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY UPDATE `role` = 'admin'",
    },
    {
      name: 'raw SQL in an UPDATE SET clause',
      sql: 'UPDATE t SET ?',
      values: [raw('a = 1')],
      expected: 'UPDATE t SET a = 1',
    },
    {
      name: 'raw SQL after another assignment',
      sql: 'UPDATE t SET b = 2, ?',
      values: [raw('a = 1')],
      expected: 'UPDATE t SET b = 2, a = 1',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Unmarked objects: an object outside an assignment list stays one quoted string', () => {
  const queries = [
    {
      name: 'an object on the right-hand side of an assignment',
      sql: 'UPDATE t SET a = ?',
      values: [{ a: 1 }],
      expected: "UPDATE t SET a = '[object Object]'",
    },
    {
      name: 'an object after SET NAMES',
      sql: 'SET NAMES ?',
      values: [{ a: 1 }],
      expected: "SET NAMES '[object Object]'",
    },
    {
      name: 'an object in FIND_IN_SET',
      sql: 'SELECT * FROM t WHERE FIND_IN_SET(?, tags)',
      values: [{ a: 1 }],
      expected: "SELECT * FROM t WHERE FIND_IN_SET('[object Object]', tags)",
    },
    {
      name: 'an object after a CHARACTER SET inside parentheses',
      sql: 'SELECT CAST(name AS CHAR CHARACTER SET utf8mb4), ? FROM t',
      values: [{ a: 1 }],
      expected:
        "SELECT CAST(name AS CHAR CHARACTER SET utf8mb4), '[object Object]' FROM t",
    },
    {
      name: 'an object inside a function call in a SET clause',
      sql: 'UPDATE t SET a = IF(x, ?, y)',
      values: [{ a: 1 }],
      expected: "UPDATE t SET a = IF(x, '[object Object]', y)",
    },
    {
      name: 'an object after a SET written in a string',
      sql: "SELECT 'SET x = 1', ?",
      values: [{ a: 1 }],
      expected: "SELECT 'SET x = 1', '[object Object]'",
    },
    {
      name: 'an object in VALUES before ON DUPLICATE KEY UPDATE',
      sql: 'INSERT INTO t (a, b) VALUES (?, ?) ON DUPLICATE KEY UPDATE b = VALUES(b)',
      values: [1, { a: 1 }],
      expected:
        "INSERT INTO t (a, b) VALUES (1, '[object Object]') ON DUPLICATE KEY UPDATE b = VALUES(b)",
    },
    {
      name: 'an object in a statement after a SET statement',
      sql: 'SET @a = 1; SELECT 1, ?',
      values: [{ a: 1 }],
      expected: "SET @a = 1; SELECT 1, '[object Object]'",
    },
    {
      name: 'a class instance with its own toString compared with a column',
      sql: 'SELECT * FROM t WHERE price = ?',
      values: [price],
      expected: "SELECT * FROM t WHERE price = '1.50'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should stringify ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Unmarked objects: an object after the assignment list ends stays one quoted string', () => {
  const queries = [
    {
      name: 'both SET and WHERE clauses',
      sql: 'UPDATE users SET ? WHERE id = ?',
      values: [expand({ name: 'foo' }, allColumns), { id: 1 }],
      expected: "UPDATE users SET `name` = 'foo' WHERE id = '[object Object]'",
    },
    {
      name: 'WHERE with multiple conditions after SET',
      sql: 'UPDATE users SET ? WHERE id = ? AND role = ?',
      values: [expand({ name: 'bar' }, allColumns), { id: 1 }, 'admin'],
      expected:
        "UPDATE users SET `name` = 'bar' WHERE id = '[object Object]' AND role = 'admin'",
    },
    {
      name: 'WHERE after multiline UPDATE SET',
      sql: `UPDATE users
       SET ?
       WHERE status = ?`,
      values: [
        expand({ name: 'foo', email: 'bar@test.com' }, allColumns),
        { status: 'active' },
      ],
      expected: `UPDATE users
       SET \`name\` = 'foo', \`email\` = 'bar@test.com'
       WHERE status = '[object Object]'`,
    },
    {
      name: 'a subquery after SET',
      sql: 'UPDATE users SET ? WHERE id IN (SELECT user_id FROM roles WHERE role = ?)',
      values: [expand({ active: true }, allColumns), { role: 'admin' }],
      expected:
        "UPDATE users SET `active` = true WHERE id IN (SELECT user_id FROM roles WHERE role = '[object Object]')",
    },
    {
      name: 'WHERE with ORDER BY/LIMIT after SET',
      sql: 'UPDATE users SET ? WHERE active = ? ORDER BY id LIMIT ?',
      values: [expand({ name: 'test' }, allColumns), { active: true }, 10],
      expected:
        "UPDATE users SET `name` = 'test' WHERE active = '[object Object]' ORDER BY id LIMIT 10",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should stringify the objects after the assignment list in ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Unmarked objects: an object compared with a column named SET stays one quoted string', () => {
  const queries = [
    {
      name: 'an object after a string compared with SET',
      sql: 'SELECT * FROM t WHERE SET = ? AND id = ?',
      values: ['x', { id: 1 }],
      expected: "SELECT * FROM t WHERE SET = 'x' AND id = '[object Object]'",
    },
    {
      name: 'every object when one is compared with SET',
      sql: 'SELECT * FROM t WHERE SET = ? AND data = ?',
      values: [{ set: 'val' }, { data: 'test' }],
      expected:
        "SELECT * FROM t WHERE SET = '[object Object]' AND data = '[object Object]'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should stringify ${name} when SET is a column name in WHERE`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});
