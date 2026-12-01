import type { SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { format as _format } from '../src/index.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';

const format = (sql: string, values?: SqlValue) => _format(sql, values, false);

describe('SELECT without values', () => {
  const queries = [
    {
      name: 'a query without placeholders',
      sql: 'SELECT * FROM users',
    },
    {
      name: 'a query with placeholders',
      sql: 'SELECT ?? FROM users WHERE id = ?',
    },
  ];

  for (const { name, sql } of queries)
    it(`should return ${name} as written`, () => {
      const actual = format(sql, []);

      assert.strictEqual(actual, sql);
    });
});

describe('SELECT with object parameter', () => {
  it('should generate a safe query for a legitimate string', () => {
    const query = format('SELECT * FROM users WHERE email = ?', [
      'admin@example.com',
    ]);

    assert.strictEqual(
      query,
      "SELECT * FROM users WHERE email = 'admin@example.com'"
    );
  });

  it('should not generate a SQL fragment for object { email: 1 }', () => {
    const query = format('SELECT * FROM users WHERE email = ?', [{ email: 1 }]);

    assert.strictEqual(
      query,
      "SELECT * FROM users WHERE email = '[object Object]'"
    );
  });
});

describe('SELECT with multiple parameters', () => {
  it('should generate a safe query for a wrong password', () => {
    const query = format(
      'SELECT * FROM users WHERE email = ? AND password = ?',
      ['admin@example.com', 'wrong_password']
    );

    assert.strictEqual(
      query,
      "SELECT * FROM users WHERE email = 'admin@example.com' AND password = 'wrong_password'"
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
});

describe('DELETE with object parameter', () => {
  it('should generate a safe query for a legitimate id', () => {
    const query = format('DELETE FROM users WHERE id = ?', [1]);

    assert.strictEqual(query, 'DELETE FROM users WHERE id = 1');
  });

  it('should not generate a SQL fragment for object { id: true }', () => {
    const query = format('DELETE FROM users WHERE id = ?', [{ id: true }]);

    assert.strictEqual(query, "DELETE FROM users WHERE id = '[object Object]'");
  });
});

describe('SET with object parameter', () => {
  const queries = [
    {
      name: 'an UPDATE SET clause',
      sql: 'UPDATE users SET ?',
      values: [{ name: 'foo', email: 'bar@test.com' }],
      expected: "UPDATE users SET `name` = 'foo', `email` = 'bar@test.com'",
    },
    {
      name: 'a SET immediately followed by the placeholder',
      sql: 'UPDATE users SET?',
      values: [{ name: 'foo' }],
      expected: "UPDATE users SET`name` = 'foo'",
    },
    {
      name: 'an INSERT SET clause',
      sql: 'INSERT INTO users SET ?',
      values: [{ name: 'foo', email: 'bar@test.com' }],
      expected:
        "INSERT INTO users SET `name` = 'foo', `email` = 'bar@test.com'",
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (name, email) VALUES (?, ?) ON DUPLICATE KEY UPDATE ?',
      values: ['foo', 'bar@test.com', { name: 'foo', email: 'bar@test.com' }],
      expected:
        "INSERT INTO users (name, email) VALUES ('foo', 'bar@test.com') ON DUPLICATE KEY UPDATE `name` = 'foo', `email` = 'bar@test.com'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should convert the object to key-value pairs for ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('SET with object parameter: whitespace the server skips reads like a space', () => {
  const whitespaces = [
    { name: 'a space', character: ' ' },
    { name: 'a tab', character: '\t' },
    { name: 'a line feed', character: '\n' },
    { name: 'a carriage return', character: '\r' },
    { name: 'a vertical tab', character: '\v' },
    { name: 'a form feed', character: '\f' },
  ];

  for (const { name, character } of whitespaces)
    it(`should read ${name} as whitespace around an object in a SET clause`, () => {
      const values = [{ name: 'foo' }];
      const afterSet = format(`UPDATE users SET${character}?`, values);
      const afterComma = format(
        `UPDATE users SET id = 1,${character}?`,
        values
      );
      const afterKeyUpdate = format(
        `INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY${character}UPDATE ?`,
        values
      );
      const afterEquals = format(
        `UPDATE users SET name =${character}?`,
        values
      );

      assert.strictEqual(
        afterSet,
        `UPDATE users SET${character}\`name\` = 'foo'`
      );
      assert.strictEqual(
        afterComma,
        `UPDATE users SET id = 1,${character}\`name\` = 'foo'`
      );
      assert.strictEqual(
        afterKeyUpdate,
        `INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY${character}UPDATE \`name\` = 'foo'`
      );
      assert.strictEqual(
        afterEquals,
        `UPDATE users SET name =${character}'[object Object]'`
      );
    });
});

describe('An object that has no column to set', () => {
  const assignmentLists = [
    {
      name: 'an empty object in an UPDATE SET clause',
      sql: 'UPDATE users SET ? WHERE id = 1',
      values: [{}],
    },
    {
      name: 'an empty object in an INSERT SET clause',
      sql: 'INSERT INTO users SET ?',
      values: [{}],
    },
    {
      name: 'an empty object in an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (name) VALUES (?) ON DUPLICATE KEY UPDATE ?',
      values: ['foo', {}],
    },
    {
      name: 'an object holding only functions',
      sql: 'UPDATE users SET ?',
      values: [{ fn: () => {} }],
    },
    {
      name: 'an empty Map',
      sql: 'UPDATE users SET ?',
      values: [new Map()],
    },
  ];

  for (const { name, sql, values } of assignmentLists)
    it(`should refuse ${name}`, () => {
      assert.throws(() => format(sql, values), noColumnToSet);
    });

  it('should keep an empty object outside SET as an inert value', () => {
    const query = format('SELECT * FROM users WHERE ?', [{}]);

    assert.strictEqual(query, "SELECT * FROM users WHERE '[object Object]'");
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
      name: 'a WHERE clause after UPDATE SET',
      sql: 'UPDATE users SET ? WHERE id = ?',
      values: [{ name: 'foo' }, { id: 1 }],
      expected: "UPDATE users SET `name` = 'foo' WHERE id = '[object Object]'",
    },
    {
      name: 'a WHERE with multiple conditions after SET',
      sql: 'UPDATE users SET ? WHERE id = ? AND role = ?',
      values: [{ name: 'bar' }, { id: 1 }, 'admin'],
      expected:
        "UPDATE users SET `name` = 'bar' WHERE id = '[object Object]' AND role = 'admin'",
    },
    {
      name: 'a WHERE after a multiline UPDATE SET',
      sql: `UPDATE users
       SET ?
       WHERE status = ?`,
      values: [{ name: 'foo', email: 'bar@test.com' }, { status: 'active' }],
      expected: `UPDATE users
       SET \`name\` = 'foo', \`email\` = 'bar@test.com'
       WHERE status = '[object Object]'`,
    },
    {
      name: 'a subquery after SET',
      sql: 'UPDATE users SET ? WHERE id IN (SELECT user_id FROM roles WHERE role = ?)',
      values: [{ active: true }, { role: 'admin' }],
      expected:
        "UPDATE users SET `active` = true WHERE id IN (SELECT user_id FROM roles WHERE role = '[object Object]')",
    },
    {
      name: 'either side of a BETWEEN after the SET list ends',
      sql: 'UPDATE users SET ? WHERE created_at BETWEEN ? AND ?',
      values: [{ name: 'foo' }, { from: 1 }, { to: 2 }],
      expected:
        "UPDATE users SET `name` = 'foo' WHERE created_at BETWEEN '[object Object]' AND '[object Object]'",
    },
    {
      name: 'an ORDER BY/LIMIT query after SET',
      sql: 'UPDATE users SET ? WHERE active = ? ORDER BY id LIMIT ?',
      values: [{ name: 'test' }, { active: true }, 10],
      expected:
        "UPDATE users SET `name` = 'test' WHERE active = '[object Object]' ORDER BY id LIMIT 10",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should not expand an object in ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('BigInt parameter', () => {
  const queries = [
    {
      name: 'a BigInt at the largest safe integer',
      sql: 'SELECT * FROM users WHERE id = ?',
      values: [BigInt('9007199254740991')],
      expected: 'SELECT * FROM users WHERE id = 9007199254740991',
    },
    {
      name: 'a BigInt beyond the safe integers in an INSERT',
      sql: 'INSERT INTO stats (value) VALUES (?)',
      values: [BigInt('123456789012345678901234567890')],
      expected:
        'INSERT INTO stats (value) VALUES (123456789012345678901234567890)',
    },
    {
      name: 'a negative BigInt',
      sql: 'SELECT * FROM accounts WHERE balance = ?',
      values: [BigInt('-9007199254740991')],
      expected: 'SELECT * FROM accounts WHERE balance = -9007199254740991',
    },
    {
      name: 'a BigInt zero',
      sql: 'SELECT * FROM counters WHERE count = ?',
      values: [BigInt(0)],
      expected: 'SELECT * FROM counters WHERE count = 0',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should format ${name} as its digits`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Uint8Array parameter', () => {
  const queries = [
    {
      name: 'a Uint8Array in a SELECT, as a hex literal',
      sql: 'SELECT * FROM files WHERE data = ?',
      values: [new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f])],
      expected: "SELECT * FROM files WHERE data = X'48656c6c6f'",
    },
    {
      name: 'a Uint8Array in an INSERT, as a hex literal',
      sql: 'INSERT INTO files (name, data) VALUES (?, ?)',
      values: ['test', new Uint8Array([0xde, 0xad, 0xbe, 0xef])],
      expected: "INSERT INTO files (name, data) VALUES ('test', X'deadbeef')",
    },
    {
      name: 'an empty Uint8Array, as an empty hex literal',
      sql: 'SELECT * FROM files WHERE data = ?',
      values: [new Uint8Array([])],
      expected: "SELECT * FROM files WHERE data = X''",
    },
    {
      name: 'a Uint8Array after SET, as a hex literal rather than key = value pairs',
      sql: 'UPDATE files SET ?',
      values: [new Uint8Array([0x01, 0x02])],
      expected: "UPDATE files SET X'0102'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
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
    it(`should not expand ${name} when SET is a column name in WHERE`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});
