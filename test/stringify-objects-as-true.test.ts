import type { SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { format as _format } from '../src/index.ts';

const format = (sql: string, values?: SqlValue) => _format(sql, values, true);

describe('SELECT with object parameter', () => {
  it('should not generate a SQL fragment for object { email: 1 }', () => {
    const query = format('SELECT * FROM users WHERE email = ?', [{ email: 1 }]);

    assert.strictEqual(
      query,
      "SELECT * FROM users WHERE email = '[object Object]'"
    );
  });
});

describe('SELECT with multiple parameters', () => {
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
});

describe('DELETE with object parameter', () => {
  it('should not generate a SQL fragment for object { id: true }', () => {
    const query = format('DELETE FROM users WHERE id = ?', [{ id: true }]);

    assert.strictEqual(query, "DELETE FROM users WHERE id = '[object Object]'");
  });
});

describe('SET with object parameter', () => {
  const queries = [
    {
      name: 'an object in an UPDATE SET clause',
      sql: 'UPDATE users SET ?',
      values: [{ name: 'foo', email: 'bar@test.com' }],
      expected: "UPDATE users SET '[object Object]'",
    },
    {
      name: 'a Map in an UPDATE SET clause',
      sql: 'UPDATE users SET ?',
      values: [new Map([['role', 'admin']])],
      expected: "UPDATE users SET '[object Map]'",
    },
    {
      name: 'an object placed right after SET',
      sql: 'UPDATE users SET?',
      values: [{ name: 'foo' }],
      expected: "UPDATE users SET'[object Object]'",
    },
    {
      name: 'an object in an INSERT SET clause',
      sql: 'INSERT INTO users SET ?',
      values: [{ name: 'foo', email: 'bar@test.com' }],
      expected: "INSERT INTO users SET '[object Object]'",
    },
    {
      name: 'an object in an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (name, email) VALUES (?, ?) ON DUPLICATE KEY UPDATE ?',
      values: ['foo', 'bar@test.com', { name: 'foo', email: 'bar@test.com' }],
      expected:
        "INSERT INTO users (name, email) VALUES ('foo', 'bar@test.com') ON DUPLICATE KEY UPDATE '[object Object]'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should stringify ${name} instead of expanding it`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('SELECT and INSERT with Date parameter', () => {
  const queries = [
    {
      name: 'a SELECT',
      sql: 'SELECT * FROM events WHERE created_at = ?',
      values: [new Date(2026, 0, 1, 7, 30)],
      expected:
        "SELECT * FROM events WHERE created_at = '2026-01-01 07:30:00.000'",
    },
    {
      name: 'an INSERT',
      sql: 'INSERT INTO logs (message, created_at) VALUES (?, ?)',
      values: ['test', new Date(2025, 11, 31, 21, 0)],
      expected:
        "INSERT INTO logs (message, created_at) VALUES ('test', '2025-12-31 21:00:00.000')",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should format a Date in ${name} as a datetime string, not as [object Object]`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Object placeholder after SET but outside SET clause', () => {
  const queries = [
    {
      name: 'both SET and WHERE clauses',
      sql: 'UPDATE users SET ? WHERE id = ?',
      values: [{ name: 'foo' }, { id: 1 }],
      expected:
        "UPDATE users SET '[object Object]' WHERE id = '[object Object]'",
    },
    {
      name: 'WHERE with multiple conditions after SET',
      sql: 'UPDATE users SET ? WHERE id = ? AND role = ?',
      values: [{ name: 'bar' }, { id: 1 }, 'admin'],
      expected:
        "UPDATE users SET '[object Object]' WHERE id = '[object Object]' AND role = 'admin'",
    },
    {
      name: 'WHERE after multiline UPDATE SET',
      sql: `UPDATE users
       SET ?
       WHERE status = ?`,
      values: [{ name: 'foo', email: 'bar@test.com' }, { status: 'active' }],
      expected: `UPDATE users
       SET '[object Object]'
       WHERE status = '[object Object]'`,
    },
    {
      name: 'a subquery after SET',
      sql: 'UPDATE users SET ? WHERE id IN (SELECT user_id FROM roles WHERE role = ?)',
      values: [{ active: true }, { role: 'admin' }],
      expected:
        "UPDATE users SET '[object Object]' WHERE id IN (SELECT user_id FROM roles WHERE role = '[object Object]')",
    },
    {
      name: 'WHERE with ORDER BY/LIMIT after SET',
      sql: 'UPDATE users SET ? WHERE active = ? ORDER BY id LIMIT ?',
      values: [{ name: 'test' }, { active: true }, 10],
      expected:
        "UPDATE users SET '[object Object]' WHERE active = '[object Object]' ORDER BY id LIMIT 10",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should stringify the objects in ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('SET as a column name', () => {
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
