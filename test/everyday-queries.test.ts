import type { EscapeOptions, SqlValue } from '../src/index.ts';
import type { NonFiniteNumber } from './__utils__/nonFiniteNumber.ts';
import { Buffer } from 'node:buffer';
import vm from 'node:vm';
import { assert, describe, it } from 'poku';
import { createOptions, escape, escapeId, expand, raw } from '../src/index.ts';
import { callWith } from './__utils__/callWith.ts';
import { format } from './__utils__/format.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';
import { nonFiniteNumber } from './__utils__/nonFiniteNumber.ts';
import { notObject } from './__utils__/notObject.ts';
import { sqlNotString } from './__utils__/sqlNotString.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';
import { valuesNotArray } from './__utils__/valuesNotArray.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };

describe('Everyday queries: each value takes its placeholder in order, escaped by its type', () => {
  const queries = [
    {
      name: 'named columns of an UPDATE',
      sql: 'UPDATE users SET foo = ?, bar = ? WHERE id = ?',
      values: ['value1', 'value2', 42],
      expected: "UPDATE users SET foo = 'value1', bar = 'value2' WHERE id = 42",
    },
    {
      name: 'mixed types in an UPDATE, with a quote escaped',
      sql: 'UPDATE t SET active = ?, count = ?, name = ? WHERE id = ?',
      values: [true, 100, "O'Brien", 1],
      expected:
        "UPDATE t SET active = true, count = 100, name = 'O\\'Brien' WHERE id = 1",
    },
    {
      name: 'the arguments of a CALL',
      sql: 'CALL my_procedure(?, ?, ?)',
      values: [1, 'test', true],
      expected: "CALL my_procedure(1, 'test', true)",
    },
    {
      name: 'a null argument of a CALL',
      sql: 'CALL process_data(?, ?)',
      values: [null, 'value'],
      expected: "CALL process_data(NULL, 'value')",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should handle string parameters in a multiline query', () => {
    const query = format(
      `SELECT *
       FROM users
       WHERE email = ?
         AND active = ?`,
      ['admin@example.com', true]
    );

    assert.strictEqual(
      query,
      `SELECT *
       FROM users
       WHERE email = 'admin@example.com'
         AND active = true`
    );
  });

  it('should handle placeholders in a nested subquery', () => {
    const query = format(
      `SELECT * FROM users
       WHERE id IN (SELECT user_id FROM orders WHERE total > ?)
         AND status = ?`,
      [100, 'active']
    );

    assert.strictEqual(
      query,
      `SELECT * FROM users
       WHERE id IN (SELECT user_id FROM orders WHERE total > 100)
         AND status = 'active'`
    );
  });
});

describe('Everyday queries: the placeholders inside expressions and session assignments take their values in order', () => {
  const queries = [
    {
      name: 'a CASE that maps status labels',
      sql: 'SELECT id, CASE status WHEN ? THEN ? WHEN ? THEN ? WHEN ? THEN ? ELSE ? END AS status_label FROM orders',
      values: [
        'pending',
        'Pending',
        'shipped',
        'Shipped',
        'delivered',
        'Delivered',
        'Unknown',
      ],
      expected:
        "SELECT id, CASE status WHEN 'pending' THEN 'Pending' WHEN 'shipped' THEN 'Shipped' WHEN 'delivered' THEN 'Delivered' ELSE 'Unknown' END AS status_label FROM orders",
    },
    {
      name: 'a CASE that picks pricing tiers',
      sql: 'SELECT product_id, CASE WHEN quantity >= ? THEN price * ? WHEN quantity >= ? THEN price * ? ELSE price END AS final_price FROM cart',
      values: [100, 0.8, 50, 0.9],
      expected:
        'SELECT product_id, CASE WHEN quantity >= 100 THEN price * 0.8 WHEN quantity >= 50 THEN price * 0.9 ELSE price END AS final_price FROM cart',
    },
    {
      name: 'a CASE that maps role permissions',
      sql: 'SELECT user_id, CASE role WHEN ? THEN ? WHEN ? THEN ? ELSE ? END AS can_delete FROM users WHERE id = ?',
      values: ['admin', true, 'moderator', true, false, 42],
      expected:
        "SELECT user_id, CASE role WHEN 'admin' THEN true WHEN 'moderator' THEN true ELSE false END AS can_delete FROM users WHERE id = 42",
    },
    {
      name: 'a COALESCE fallback chain',
      sql: 'SELECT COALESCE(display_name, username, ?) AS name FROM users WHERE id = ?',
      values: ['Anonymous User', 123],
      expected:
        "SELECT COALESCE(display_name, username, 'Anonymous User') AS name FROM users WHERE id = 123",
    },
    {
      name: 'a query that falls back with IFNULL',
      sql: 'SELECT id, name, IFNULL(promo_price, regular_price) AS price FROM products WHERE category = ?',
      values: ['electronics'],
      expected:
        "SELECT id, name, IFNULL(promo_price, regular_price) AS price FROM products WHERE category = 'electronics'",
    },
    {
      name: 'a COALESCE fallback to a default address',
      sql: 'SELECT COALESCE(shipping_address, billing_address, ?) AS address FROM orders WHERE id = ?',
      values: ['No address provided', 456],
      expected:
        "SELECT COALESCE(shipping_address, billing_address, 'No address provided') AS address FROM orders WHERE id = 456",
    },
    {
      name: 'an IF that picks an availability label',
      sql: 'SELECT name, IF(stock > ?, ?, ?) AS availability FROM products',
      values: [0, 'In Stock', 'Out of Stock'],
      expected:
        "SELECT name, IF(stock > 0, 'In Stock', 'Out of Stock') AS availability FROM products",
    },
    {
      name: 'an IF that compares with a raw NOW()',
      sql: 'SELECT email, IF(expires_at > ?, ?, ?) AS status FROM subscriptions',
      values: [raw('NOW()'), 'active', 'expired'],
      expected:
        "SELECT email, IF(expires_at > NOW(), 'active', 'expired') AS status FROM subscriptions",
    },
    {
      name: 'session variables set for audit triggers',
      sql: 'SET @current_user_id = ?, @current_user_ip = ?',
      values: [42, '192.168.1.100'],
      expected: "SET @current_user_id = 42, @current_user_ip = '192.168.1.100'",
    },
    {
      name: 'a session time zone',
      sql: 'SET time_zone = ?',
      values: ['-03:00'],
      expected: "SET time_zone = '-03:00'",
    },
    {
      name: 'an INSERT of an order total',
      sql: 'INSERT INTO orders (customer_id, total) VALUES (?, ?)',
      values: [100, 250.5],
      expected: 'INSERT INTO orders (customer_id, total) VALUES (100, 250.5)',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind the values of ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: a dynamic table and an object expand in one UPDATE', () => {
  const queries = [
    {
      name: 'a plain object',
      sql: 'UPDATE ?? SET ? WHERE id = ?',
      values: ['users', { name: 'John', age: 30 }, 42],
      expected: "UPDATE `users` SET `name` = 'John', `age` = 30 WHERE id = 42",
    },
    {
      name: 'an object holding a raw value',
      sql: 'UPDATE ?? SET ? WHERE id = ?',
      values: ['posts', { title: 'Hello', updated_at: raw('NOW()') }, 1],
      expected:
        "UPDATE `posts` SET `title` = 'Hello', `updated_at` = NOW() WHERE id = 1",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should quote the table and expand ${name}`, () => {
      const actual = format(sql, values, expandObjects);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: nested arrays become the grouped rows of a bulk INSERT', () => {
  const date = new Date(2024, 0, 15, 10, 30, 0, 0);
  const queries = [
    {
      name: 'rows of numbers and strings',
      sql: 'INSERT INTO t VALUES ?',
      values: [
        [
          [1, 'a'],
          [2, 'b'],
          [3, 'c'],
        ],
      ],
      expected: "INSERT INTO t VALUES (1, 'a'), (2, 'b'), (3, 'c')",
    },
    {
      name: 'rows that mix numbers, strings, booleans, and null',
      sql: 'INSERT INTO users (id, name, active) VALUES ?',
      values: [
        [
          [1, 'Alice', true],
          [2, 'Bob', false],
          [3, null, true],
        ],
      ],
      expected:
        "INSERT INTO users (id, name, active) VALUES (1, 'Alice', true), (2, 'Bob', false), (3, NULL, true)",
    },
    {
      name: 'rows that hold Dates',
      sql: 'INSERT INTO events VALUES ?',
      values: [
        [
          [1, 'Event A', date],
          [2, 'Event B', date],
        ],
      ],
      expected:
        "INSERT INTO events VALUES (1, 'Event A', '2024-01-15 10:30:00.000'), (2, 'Event B', '2024-01-15 10:30:00.000')",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should group ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: an array bound in IN (?) becomes a list', () => {
  const queries = [
    {
      name: 'numbers',
      sql: 'SELECT * FROM users WHERE id IN (?)',
      values: [[1, 2, 3]],
      expected: 'SELECT * FROM users WHERE id IN (1, 2, 3)',
    },
    {
      name: 'strings',
      sql: 'SELECT * FROM users WHERE status IN (?)',
      values: [['active', 'pending', 'review']],
      expected:
        "SELECT * FROM users WHERE status IN ('active', 'pending', 'review')",
    },
    {
      name: 'mixed types',
      sql: 'SELECT * FROM items WHERE code IN (?)',
      values: [[1, 'abc', null]],
      expected: "SELECT * FROM items WHERE code IN (1, 'abc', NULL)",
    },
    {
      name: 'two arrays for two IN clauses',
      sql: 'SELECT * FROM t WHERE a IN (?) AND b IN (?)',
      values: [
        [1, 2],
        ['x', 'y'],
      ],
      expected: "SELECT * FROM t WHERE a IN (1, 2) AND b IN ('x', 'y')",
    },
    {
      name: 'an empty array',
      sql: 'SELECT * FROM t WHERE id IN (?)',
      values: [[]],
      expected: 'SELECT * FROM t WHERE id IN ()',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should list ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should escape an empty array as an empty list', () => {
    assert.strictEqual(escape([]), '');
  });
});

describe('Everyday queries: ON DUPLICATE KEY UPDATE expands an object, raw values included', () => {
  const queries = [
    {
      name: 'an object of raw values',
      sql: 'INSERT INTO counters (id, count) VALUES (?, ?) ON DUPLICATE KEY UPDATE ?',
      values: [1, 0, { count: raw('count + 1'), updated_at: raw('NOW()') }],
      expected:
        'INSERT INTO counters (id, count) VALUES (1, 0) ON DUPLICATE KEY UPDATE `count` = count + 1, `updated_at` = NOW()',
    },
    {
      name: 'an object that mixes raw and escaped values',
      sql: 'INSERT INTO t (id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE ?',
      values: [
        1,
        'test',
        { name: 'updated', modified: raw('CURRENT_TIMESTAMP') },
      ],
      expected:
        "INSERT INTO t (id, name) VALUES (1, 'test') ON DUPLICATE KEY UPDATE `name` = 'updated', `modified` = CURRENT_TIMESTAMP",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should expand ${name}`, () => {
      const actual = format(sql, values, expandObjects);

      assert.strictEqual(actual, expected);
    });

  it('should expand one object after SET and another after ON DUPLICATE KEY UPDATE', () => {
    const lesson = {
      room: 'Math101',
      date: '2024-01-15',
      text: 'Lesson content',
      type: 'lecture',
      image: 'image.png',
      file: 'notes.pdf',
    };
    const { room, date, type, ...changes } = lesson;
    const sql = format(
      'INSERT INTO column SET ? ON DUPLICATE KEY UPDATE ?',
      [lesson, changes],
      { unsafe: { expandObjects: true } }
    );

    assert.strictEqual(
      sql,
      "INSERT INTO column SET `room` = 'Math101', `date` = '2024-01-15', `text` = 'Lesson content', `type` = 'lecture', `image` = 'image.png', `file` = 'notes.pdf' ON DUPLICATE KEY UPDATE `text` = 'Lesson content', `image` = 'image.png', `file` = 'notes.pdf'"
    );
  });
});

describe('Everyday queries: with expandObjects, an object in SET expands as mysqljs/mysql expands it', () => {
  it('should expand an object when format receives expandObjects', () => {
    const sql = format('UPDATE t SET ?', [{ a: 1, b: 'x' }], expandObjects);

    assert.strictEqual(sql, "UPDATE t SET `a` = 1, `b` = 'x'");
  });

  it('should refuse an unmarked object in SET when format receives no options, and expand an object marked with its columns', () => {
    const marked = format('UPDATE t SET ?', [
      expand({ foo: 'bar', role: 'admin' }, { columns: ['foo'] }),
    ]);

    assert.throws(
      () => format('UPDATE t SET ?', [{ foo: 'bar' }]),
      unmarkedObjectToSet
    );
    assert.strictEqual(marked, "UPDATE t SET `foo` = 'bar'");
  });

  it('should expand an object when escape receives expandObjects', () => {
    const result = escape({ a: 1 }, expandObjects);

    assert.strictEqual(result, '`a` = 1');
  });
});

describe('Everyday queries: an array bound to ?? becomes a list of identifiers', () => {
  const queries: {
    name: string;
    sql: string;
    values: SqlValue[];
    options?: EscapeOptions;
    expected: string;
  }[] = [
    {
      name: 'plain column names',
      sql: 'SELECT ?? FROM users',
      values: [['id', 'name', 'email']],
      expected: 'SELECT `id`, `name`, `email` FROM users',
    },
    {
      name: 'qualified column names',
      sql: 'SELECT ?? FROM users u',
      values: [['u.id', 'u.name']],
      options: { unsafe: { qualifiedNames: true } },
      expected: 'SELECT `u`.`id`, `u`.`name` FROM users u',
    },
    {
      name: 'dotted column names, each as one name',
      sql: 'SELECT ?? FROM users u',
      values: [['u.id', 'u.name']],
      expected: 'SELECT `u.id`, `u.name` FROM users u',
    },
  ];

  for (const { name, sql, values, options, expected } of queries)
    it(`should list ${name}`, () => {
      const actual = format(sql, values, options);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: null and undefined are written as NULL', () => {
  const queries = [
    {
      name: 'a null value in an INSERT',
      sql: 'INSERT INTO t (a, b, c) VALUES (?, ?, ?)',
      values: [1, null, 'x'],
      expected: "INSERT INTO t (a, b, c) VALUES (1, NULL, 'x')",
    },
    {
      name: 'an undefined value in an INSERT',
      sql: 'INSERT INTO t (a, b) VALUES (?, ?)',
      values: [1, undefined],
      expected: 'INSERT INTO t (a, b) VALUES (1, NULL)',
    },
    {
      name: 'a null value after IS',
      sql: 'SELECT * FROM t WHERE deleted_at IS ?',
      values: [null],
      expected: 'SELECT * FROM t WHERE deleted_at IS NULL',
    },
    {
      name: 'a null value after IS NOT',
      sql: 'SELECT * FROM t WHERE value IS NOT ?',
      values: [null],
      expected: 'SELECT * FROM t WHERE value IS NOT NULL',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name} as NULL`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: a Buffer is written as a hex literal', () => {
  const queries = [
    {
      name: 'a Buffer in an INSERT',
      sql: 'INSERT INTO t (data) VALUES (?)',
      values: [Buffer.from([0xde, 0xad, 0xbe, 0xef])],
      expected: "INSERT INTO t (data) VALUES (X'deadbeef')",
    },
    {
      name: 'a Buffer in an UPDATE',
      sql: 'UPDATE t SET data = ? WHERE id = ?',
      values: [Buffer.from([0x01, 0x02, 0x03]), 1],
      expected: "UPDATE t SET data = X'010203' WHERE id = 1",
    },
    {
      name: 'an empty Buffer',
      sql: 'INSERT INTO t (data) VALUES (?)',
      values: [Buffer.alloc(0)],
      expected: "INSERT INTO t (data) VALUES (X'')",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name} as a hex literal`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should escape an empty Buffer as an empty hex literal', () => {
    const actual = escape(Buffer.alloc(0));

    assert.strictEqual(actual, "X''");
  });
});

describe('Everyday queries: a Uint8Array is written as a hex literal', () => {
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
      name: 'a Uint8Array over part of a buffer, as only the bytes it views',
      sql: 'SELECT * FROM files WHERE data = ?',
      values: [new Uint8Array(new Uint8Array([1, 2, 3, 4]).buffer, 1, 2)],
      expected: "SELECT * FROM files WHERE data = X'0203'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
      const actual = format(sql, values, { unsafe: { expandObjects: true } });

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: a list or a buffer is refused where format expects an assignment list', () => {
  const assignmentLists = [
    { name: 'an UPDATE SET clause', sql: 'UPDATE t SET ? WHERE id = 1' },
    {
      name: 'a SET clause with no space before the placeholder',
      sql: 'UPDATE t SET?',
    },
    {
      name: 'a SET clause with the placeholder on its own indented line',
      sql: 'UPDATE t\n  SET\n    ?\n  WHERE id = 1',
    },
    { name: 'an INSERT SET clause', sql: 'INSERT INTO t SET ?' },
    { name: 'a lowercase SET clause', sql: 'update t set ?' },
    {
      name: 'a SET clause after another assignment',
      sql: 'UPDATE t SET a = 1, ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
    },
    {
      name: 'a lowercase ON DUPLICATE KEY UPDATE clause',
      sql: 'insert into t (id) values (1) on duplicate key update ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause after another assignment',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE a = 1, ?',
    },
    { name: 'a session SET statement', sql: 'SET ?' },
  ];
  const listsAndBuffers: { name: string; make: () => SqlValue }[] = [
    { name: 'an array', make: () => ['a', 'b'] },
    { name: 'an array of one value', make: () => [1] },
    { name: 'an empty array', make: () => [] },
    { name: 'nested arrays', make: () => [[1, 'a']] },
    { name: 'a Set', make: () => new Set(['a', 'b']) },
    { name: 'a Buffer', make: () => Buffer.from([0x01, 0x02]) },
    { name: 'a Uint8Array', make: () => new Uint8Array([0x01, 0x02]) },
  ];

  for (const { name: list, sql } of assignmentLists)
    for (const { name, make } of listsAndBuffers)
      it(`should refuse ${name} in ${list}, where it sets no column`, () => {
        assert.throws(() => format(sql, [make()]), listBufferOrDateToSet);
        assert.throws(
          () => format(sql, [make()], expandObjects),
          listBufferOrDateToSet
        );
      });

  it('should write a list of raw SQL in an assignment list, whose text may set the columns', () => {
    const values = [[raw('a = 1'), raw('b = NOW()')]];
    const withExpandObjects = format('UPDATE t SET ?', values, expandObjects);
    const byDefault = format('UPDATE t SET ?', values);

    assert.strictEqual(withExpandObjects, 'UPDATE t SET a = 1, b = NOW()');
    assert.strictEqual(byDefault, 'UPDATE t SET a = 1, b = NOW()');
  });
});

describe('Everyday queries: a list or a buffer stays a value outside an assignment list', () => {
  const queries: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'an array in IN (?)',
      sql: 'SELECT * FROM t WHERE id IN (?)',
      values: [[1, 2]],
      expected: 'SELECT * FROM t WHERE id IN (1, 2)',
    },
    {
      name: 'an array in IN (?) after a SET clause',
      sql: 'UPDATE t SET a = 1 WHERE id IN (?)',
      values: [[1, 2]],
      expected: 'UPDATE t SET a = 1 WHERE id IN (1, 2)',
    },
    {
      name: 'nested arrays in a bulk INSERT',
      sql: 'INSERT INTO t (a, b) VALUES ?',
      values: [
        [
          [1, 'a'],
          [2, 'b'],
        ],
      ],
      expected: "INSERT INTO t (a, b) VALUES (1, 'a'), (2, 'b')",
    },
    {
      name: 'nested arrays in a bulk INSERT before ON DUPLICATE KEY UPDATE',
      sql: 'INSERT INTO t (a, b) VALUES ? ON DUPLICATE KEY UPDATE b = VALUES(b)',
      values: [[[1, 'a']]],
      expected:
        "INSERT INTO t (a, b) VALUES (1, 'a') ON DUPLICATE KEY UPDATE b = VALUES(b)",
    },
    {
      name: 'nested arrays in a bulk INSERT after a SET statement',
      sql: 'SET @a = 1; INSERT INTO t (a, b) VALUES ?',
      values: [[[1, 'a']]],
      expected: "SET @a = 1; INSERT INTO t (a, b) VALUES (1, 'a')",
    },
    {
      name: 'a Buffer after a comma in VALUES',
      sql: 'INSERT INTO files (name, data) VALUES (?, ?)',
      values: ['a', Buffer.from([0x01, 0x02])],
      expected: "INSERT INTO files (name, data) VALUES ('a', X'0102')",
    },
    {
      name: 'a Buffer after = in a SET clause',
      sql: 'UPDATE files SET data = ? WHERE id = 1',
      values: [Buffer.from([0x01, 0x02])],
      expected: "UPDATE files SET data = X'0102' WHERE id = 1",
    },
    {
      name: 'a Uint8Array after = in an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO files (id) VALUES (1) ON DUPLICATE KEY UPDATE data = ?',
      values: [new Uint8Array([0x01, 0x02])],
      expected:
        "INSERT INTO files (id) VALUES (1) ON DUPLICATE KEY UPDATE data = X'0102'",
    },
    {
      name: 'an array after SET NAMES',
      sql: 'SET NAMES ?',
      values: [['utf8mb4']],
      expected: "SET NAMES 'utf8mb4'",
    },
    {
      name: 'an array in FIND_IN_SET',
      sql: 'SELECT * FROM t WHERE FIND_IN_SET(?, tags)',
      values: [['a']],
      expected: "SELECT * FROM t WHERE FIND_IN_SET('a', tags)",
    },
    {
      name: 'a Set inside a function call in a SET clause',
      sql: 'UPDATE t SET a = IF(x, ?, y)',
      values: [new Set([1])],
      expected: 'UPDATE t SET a = IF(x, 1, y)',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
      const withExpandObjects = format(sql, values, expandObjects);
      const byDefault = format(sql, values);

      assert.strictEqual(withExpandObjects, expected);
      assert.strictEqual(byDefault, expected);
    });
});

describe('Everyday queries: a single value given instead of an array throws, and takes the first placeholder given in one', () => {
  const queries: {
    name: string;
    sql: string;
    value: SqlValue;
    received: string;
    expected: string;
  }[] = [
    {
      name: 'a number',
      sql: 'SELECT * FROM t WHERE id = ?',
      value: 42,
      received: 'number',
      expected: 'SELECT * FROM t WHERE id = 42',
    },
    {
      name: 'a string',
      sql: 'SELECT * FROM t WHERE name = ?',
      value: 'John',
      received: 'string',
      expected: "SELECT * FROM t WHERE name = 'John'",
    },
    {
      name: 'a boolean',
      sql: 'SELECT * FROM t WHERE active = ?',
      value: true,
      received: 'boolean',
      expected: 'SELECT * FROM t WHERE active = true',
    },
    {
      name: 'null',
      sql: 'SELECT * FROM t WHERE name <=> ?',
      value: null,
      received: 'null',
      expected: 'SELECT * FROM t WHERE name <=> NULL',
    },
    {
      name: 'an object',
      sql: 'SELECT * FROM t WHERE id = ?',
      value: { id: 1 },
      received: 'object',
      expected: "SELECT * FROM t WHERE id = '[object Object]'",
    },
    {
      name: 'a marked object',
      sql: 'UPDATE t SET ?',
      value: expand({ id: 1 }, { columns: ['id'] }),
      received: 'object',
      expected: 'UPDATE t SET `id` = 1',
    },
    {
      name: 'a Set',
      sql: 'SELECT * FROM t WHERE id IN (?)',
      value: new Set([1, 2]),
      received: 'object',
      expected: 'SELECT * FROM t WHERE id IN (1, 2)',
    },
    {
      name: 'a number for a query without a placeholder',
      sql: 'SELECT 1',
      value: 42,
      received: 'number',
      expected: 'SELECT 1',
    },
  ];

  for (const { name, sql, value, received, expected } of queries)
    it(`should refuse ${name} given alone, and bind it given in an array`, () => {
      const actual = format(sql, [value]);

      assert.throws(callWith(format, sql, value), valuesNotArray(received));
      assert.strictEqual(actual, expected);
    });

  it('should tell an array by what it is: one from another realm is bound, and an object shaped as one throws', () => {
    const sql = 'SELECT * FROM t WHERE id = ?';
    const fromAnotherRealm: SqlValue[] = vm.runInNewContext('[42]');
    const actual = format(sql, fromAnotherRealm);

    assert.strictEqual(actual, 'SELECT * FROM t WHERE id = 42');
    assert.throws(
      callWith(format, sql, { 0: 42, length: 1 }),
      valuesNotArray('object')
    );
  });
});

describe('Everyday queries: a query that is not a string throws, with values or without', () => {
  const prepared = createOptions({ timezone: 'Z' });
  // biome-ignore lint/style/useConsistentBuiltinInstantiation: testing a String object at runtime
  const stringObject = new String('SELECT ?');
  const queries: { name: string; sql: unknown }[] = [
    { name: 'a number', sql: 42 },
    { name: 'a BigInt', sql: 42n },
    { name: 'undefined', sql: undefined },
    { name: 'null', sql: null },
    { name: 'a boolean', sql: true },
    { name: 'an object', sql: { sql: 'SELECT ?' } },
    { name: 'a String object', sql: stringObject },
    { name: 'an array', sql: ['SELECT ?'] },
    { name: 'a symbol', sql: Symbol('SELECT ?') },
    { name: 'a function', sql: () => 'SELECT ?' },
  ];

  for (const { name, sql } of queries)
    it(`should refuse ${name} as the query, with no values, an empty array, or a value to write`, () => {
      assert.throws(callWith(format, sql), sqlNotString);
      assert.throws(callWith(format, sql, [], prepared), sqlNotString);
      assert.throws(
        callWith(format, sql, ['a'], { timezone: 'Z' }),
        sqlNotString
      );
    });

  it('should report a wrong values or options argument before a query that is not a string', () => {
    assert.throws(callWith(format, 42, 42), valuesNotArray('number'));
    assert.throws(
      callWith(format, 42, [], true),
      notObject('argument options', 'boolean')
    );
    assert.throws(
      callWith(format, 42, ['a'], { timezon: 'Z' }),
      unknownOption('timezon', 'timezone, sqlMode, and unsafe')
    );
  });
});

describe('Everyday queries: an empty array of values leaves the query as written', () => {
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

describe('Everyday queries: identifier and value placeholders in one query take their values in order', () => {
  const queries = [
    {
      name: 'a dynamic table, columns, and value',
      sql: 'SELECT ?? FROM ?? WHERE ?? = ?',
      values: [['id', 'name'], 'users', 'status', 'active'],
      expected: "SELECT `id`, `name` FROM `users` WHERE `status` = 'active'",
    },
    {
      name: 'identifiers and values across WHERE, IN, and ORDER BY',
      sql: 'SELECT ??, ?? FROM ?? WHERE ?? = ? AND ?? IN (?) ORDER BY ??',
      values: [
        'id',
        'name',
        'users',
        'active',
        true,
        'role',
        ['admin', 'user'],
        'created_at',
      ],
      expected:
        "SELECT `id`, `name` FROM `users` WHERE `active` = true AND `role` IN ('admin', 'user') ORDER BY `created_at`",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should escape identifier in a multiline query', () => {
    const query = format(
      `SELECT ??
       FROM users
       WHERE ?? = ?`,
      ['name', 'email', 'test@example.com']
    );

    assert.strictEqual(
      query,
      `SELECT \`name\`
       FROM users
       WHERE \`email\` = 'test@example.com'`
    );
  });
});

describe('Everyday queries: a Date is written in the time zone given to format', () => {
  const sql = 'INSERT INTO t (created) VALUES (?)';
  const dates = [
    {
      timezone: 'Z',
      date: new Date(Date.UTC(2024, 5, 15, 12, 30, 45, 123)),
      expected: "INSERT INTO t (created) VALUES ('2024-06-15 12:30:45.123')",
    },
    {
      timezone: '+05:30',
      date: new Date(Date.UTC(2024, 5, 15, 12, 0, 0, 0)),
      expected: "INSERT INTO t (created) VALUES ('2024-06-15 17:30:00.000')",
    },
    {
      timezone: '-08:00',
      date: new Date(Date.UTC(2024, 5, 15, 12, 0, 0, 0)),
      expected: "INSERT INTO t (created) VALUES ('2024-06-15 04:00:00.000')",
    },
  ];

  for (const { timezone, date, expected } of dates)
    it(`should write a Date in the ${timezone} time zone`, () => {
      const actual = format(sql, [date], {
        unsafe: { expandObjects: true },
        timezone,
      });

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: edge numbers and the empty string are written as their SQL literal, and a number without one throws', () => {
  // biome-ignore lint/style/useConsistentBuiltinInstantiation: testing a Number object at runtime
  const numberObject = new Number(Number.NaN);
  const nonFiniteNumbers: { number: number; written: NonFiniteNumber }[] = [
    { number: Number.NaN, written: 'NaN' },
    { number: Number.POSITIVE_INFINITY, written: 'Infinity' },
    { number: Number.NEGATIVE_INFINITY, written: '-Infinity' },
  ];
  const valuePositions: { name: string; write: (number: number) => string }[] =
    [
      { name: 'escape', write: (number) => escape(number) },
      {
        name: 'a placeholder of format',
        write: (number) => format('SELECT * FROM t LIMIT ?', [number]),
      },
      {
        name: 'an array',
        write: (number) =>
          format('SELECT * FROM t WHERE id IN (?)', [[1, number]]),
      },
      {
        name: 'a nested array',
        write: (number) =>
          format('INSERT INTO t (id, a) VALUES ?', [[[1, number]]]),
      },
      {
        name: 'a Set',
        write: (number) =>
          format('SELECT * FROM t WHERE id IN (?)', [new Set([1, number])]),
      },
      {
        name: 'an object expanded in SET',
        write: (number) =>
          format('UPDATE t SET ?', [{ id: 1, a: number }], expandObjects),
      },
      {
        name: 'a Map expanded in SET',
        write: (number) =>
          format('UPDATE t SET ?', [new Map([['a', number]])], expandObjects),
      },
      {
        name: 'an expand mark',
        write: (number) =>
          format('SELECT * FROM t WHERE ?', [
            expand({ a: number }, { unsafe: { allColumns: true } }),
          ]),
      },
      {
        name: 'an object given to escape',
        write: (number) => escape({ a: number }, expandObjects),
      },
      {
        name: 'an array given to escape',
        write: (number) => escape([1, number]),
      },
      {
        name: 'an expand mark that names its column given to escape',
        write: (number) => escape(expand({ a: number }, { columns: ['a'] })),
      },
    ];
  const quotedNaN = [
    {
      name: 'NaN in a Number object as a string',
      // @ts-expect-error: testing a Number object at runtime
      write: () => format('SELECT ?', [numberObject]),
      expected: "SELECT 'NaN'",
    },
    {
      name: 'NaN as an identifier of format',
      write: () => format('SELECT ??', [Number.NaN]),
      expected: 'SELECT `NaN`',
    },
    {
      name: 'NaN given to escapeId as an identifier',
      write: () => escapeId(Number.NaN),
      expected: '`NaN`',
    },
    {
      name: 'NaN as a Map key as a column',
      write: () =>
        // @ts-expect-error: testing a number key of a Map at runtime
        format('UPDATE t SET ?', [new Map([[Number.NaN, 1]])], expandObjects),
      expected: 'UPDATE t SET `NaN` = 1',
    },
  ];

  for (const { name, write } of valuePositions)
    for (const { number, written } of nonFiniteNumbers)
      it(`should throw for ${written} in ${name}`, () => {
        assert.throws(() => write(number), nonFiniteNumber(written));
      });

  for (const { name, write, expected } of quotedNaN)
    it(`should write ${name}`, () => {
      const actual = write();

      assert.strictEqual(actual, expected);
    });

  it('should write an empty string as two quotes', () => {
    const escaped = escape('');
    const sql = format('SELECT * FROM t WHERE name = ?', ['']);

    assert.strictEqual(escaped, "''");
    assert.strictEqual(sql, "SELECT * FROM t WHERE name = ''");
  });

  it('should write zero as 0', () => {
    const escaped = escape(0);
    const sql = format('SELECT * FROM t WHERE count = ?', [0]);

    assert.strictEqual(escaped, '0');
    assert.strictEqual(sql, 'SELECT * FROM t WHERE count = 0');
  });

  it('should write the largest safe integer in full', () => {
    const escaped = escape(Number.MAX_SAFE_INTEGER);
    const sql = format('SELECT * FROM t WHERE id = ?', [
      Number.MAX_SAFE_INTEGER,
    ]);

    assert.strictEqual(escaped, '9007199254740991');
    assert.strictEqual(sql, 'SELECT * FROM t WHERE id = 9007199254740991');
  });

  it('should write a small fraction in plain digits, not in exponent form', () => {
    const escaped = escape(1.5e-5);

    assert.strictEqual(escaped, '0.000015');
  });
});

describe('Everyday queries: a BigInt is written as its digits', () => {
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
  const valuePositions = [
    {
      name: 'a BigInt given to escape',
      write: () => escape(BigInt('-9007199254740993')),
      expected: '-9007199254740993',
    },
    {
      name: 'a BigInt in an array',
      write: () => escape([BigInt(1), BigInt('9007199254740993')]),
      expected: '1, 9007199254740993',
    },
    {
      name: 'a BigInt expanded in SET',
      write: () => format('UPDATE t SET ?', [{ a: BigInt(10) }], expandObjects),
      expected: 'UPDATE t SET `a` = 10',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should format ${name} as its digits`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  for (const { name, write, expected } of valuePositions)
    it(`should write ${name} as its digits`, () => {
      const actual = write();

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: LIKE wildcards in a value are written as given, with backslashes escaped', () => {
  const queries = [
    {
      name: 'a % wildcard',
      sql: 'SELECT * FROM t WHERE name LIKE ?',
      values: ['%test%'],
      expected: "SELECT * FROM t WHERE name LIKE '%test%'",
    },
    {
      name: 'a _ wildcard',
      sql: 'SELECT * FROM t WHERE code LIKE ?',
      values: ['A_B_C'],
      expected: "SELECT * FROM t WHERE code LIKE 'A_B_C'",
    },
    {
      name: 'wildcards escaped with backslashes',
      sql: 'SELECT * FROM t WHERE path LIKE ?',
      values: ['%path\\%to\\%file%'],
      expected: "SELECT * FROM t WHERE path LIKE '%path\\\\%to\\\\%file%'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write a pattern with ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: a null field of an expanded object is written as NULL', () => {
  const queries = [
    {
      name: 'a SET clause',
      sql: 'UPDATE t SET ?',
      values: [{ name: 'test', deleted_at: null }],
      expected: "UPDATE t SET `name` = 'test', `deleted_at` = NULL",
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO t (id) VALUES (?) ON DUPLICATE KEY UPDATE ?',
      values: [1, { value: null, name: 'x' }],
      expected:
        "INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE `value` = NULL, `name` = 'x'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write a null field as NULL in ${name}`, () => {
      const actual = format(sql, values, expandObjects);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: escapeId quotes any name it is given', () => {
  const identifiers = [
    { name: 'an empty name', value: '', expected: '``' },
    { name: 'the reserved word select', value: 'select', expected: '`select`' },
    { name: 'the reserved word table', value: 'table', expected: '`table`' },
  ];

  for (const { name, value, expected } of identifiers)
    it(`should quote ${name}`, () => {
      const actual = escapeId(value);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: a JSON path stays one quoted identifier', () => {
  const paths = [
    {
      name: 'an unquoting arrow',
      value: "cert->>'$.name'",
      expected: "`cert->>'$.name'`",
    },
    {
      name: 'an arrow with a dotted path',
      value: "data->'$.user.address.city'",
      expected: "`data->'$.user.address.city'`",
    },
  ];

  for (const { name, value, expected } of paths)
    it(`should quote a JSON path with ${name} as one identifier`, () => {
      const actual = escapeId(value);

      assert.strictEqual(actual, expected);
    });

  it('should bind a JSON path to an identifier placeholder as one identifier', () => {
    const query = format('SELECT * FROM ?? WHERE (?? = ?) LIMIT ?, ?', [
      'certification',
      "cert->>'$.name'",
      'myname',
      0,
      20,
    ]);

    assert.strictEqual(
      query,
      "SELECT * FROM `certification` WHERE (`cert->>'$.name'` = 'myname') LIMIT 0, 20"
    );
  });
});

describe('Everyday queries: booleans are written as true and false', () => {
  const queries = [
    {
      name: 'a WHERE clause',
      sql: 'SELECT * FROM t WHERE active = ? AND deleted = ?',
      values: [true, false],
      expected: 'SELECT * FROM t WHERE active = true AND deleted = false',
    },
    {
      name: 'an INSERT',
      sql: 'INSERT INTO t (active) VALUES (?)',
      values: [false],
      expected: 'INSERT INTO t (active) VALUES (false)',
    },
    {
      name: 'an object expanded in SET',
      sql: 'UPDATE t SET ?',
      values: [{ active: true, archived: false }],
      expected: 'UPDATE t SET `active` = true, `archived` = false',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write booleans in ${name}`, () => {
      const actual = format(sql, values, expandObjects);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: comment markers inside backtick identifiers start no comment', () => {
  const queries = [
    {
      name: 'database and table names with double dashes',
      sql: 'INSERT INTO `db--name`.`table`(`a`, `b`) VALUES (?, ?)',
      values: [1, 'hello'],
      expected: "INSERT INTO `db--name`.`table`(`a`, `b`) VALUES (1, 'hello')",
    },
    {
      name: 'column names with double dashes',
      sql: 'INSERT INTO t (`col--1`, `col--2`) VALUES (?, ?)',
      values: [1, 2],
      expected: 'INSERT INTO t (`col--1`, `col--2`) VALUES (1, 2)',
    },
    {
      name: 'a table name with block comment markers',
      sql: 'INSERT INTO `table/*name*/` VALUES (?)',
      values: [1],
      expected: 'INSERT INTO `table/*name*/` VALUES (1)',
    },
    {
      name: 'a table name with an escaped backtick',
      sql: 'INSERT INTO `table``name` VALUES (?)',
      values: [1],
      expected: 'INSERT INTO `table``name` VALUES (1)',
    },
    {
      name: 'several identifiers with mixed comment markers',
      sql: 'SELECT * FROM `db--1`.`table/*test*/` WHERE `col--id` = ?',
      values: [42],
      expected: 'SELECT * FROM `db--1`.`table/*test*/` WHERE `col--id` = 42',
    },
    {
      name: 'an UPDATE of identifiers with double dashes',
      sql: 'UPDATE `table--name` SET `col--1` = ? WHERE id = ?',
      values: ['value', 1],
      expected: "UPDATE `table--name` SET `col--1` = 'value' WHERE id = 1",
    },
    {
      name: 'a ?? list of names with double dashes',
      sql: 'SELECT ?? FROM `users--table` WHERE id = ?',
      values: [['col--1', 'col--2'], 1],
      expected: 'SELECT `col--1`, `col--2` FROM `users--table` WHERE id = 1',
    },
    {
      name: 'a ?? list in a query with no backtick identifier',
      sql: 'SELECT ?? FROM users WHERE id = ?',
      values: [['id', 'name'], 1],
      expected: 'SELECT `id`, `name` FROM users WHERE id = 1',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind every placeholder after ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: a Set binds like an array and a Map like an object', () => {
  const queries: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'a Set of numbers in IN (?), as a list',
      sql: 'SELECT * FROM users WHERE id IN (?)',
      values: [new Set([1, 2, 3])],
      expected: 'SELECT * FROM users WHERE id IN (1, 2, 3)',
    },
    {
      name: 'a Set of strings in IN (?), as a list',
      sql: 'SELECT * FROM users WHERE status IN (?)',
      values: [new Set(['active', 'pending'])],
      expected: "SELECT * FROM users WHERE status IN ('active', 'pending')",
    },
    {
      name: 'a Set of one value, as that value',
      sql: 'SELECT ?',
      values: [new Set([42])],
      expected: 'SELECT 42',
    },
    {
      name: 'a Map in SET, as key = value pairs',
      sql: 'UPDATE t SET ?',
      values: [
        new Map<string, number | string>([
          ['name', 'foo'],
          ['count', 7],
        ]),
      ],
      expected: "UPDATE t SET `name` = 'foo', `count` = 7",
    },
    {
      name: 'a Map outside SET, as one inert string',
      sql: 'SELECT * FROM t WHERE data = ?',
      values: [new Map([['x', 1]])],
      expected: "SELECT * FROM t WHERE data = '[object Map]'",
    },
    {
      name: 'an empty Set in IN (?), as an empty list',
      sql: 'SELECT * FROM t WHERE id IN (?)',
      values: [new Set()],
      expected: 'SELECT * FROM t WHERE id IN ()',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
      const actual = format(sql, values, expandObjects);

      assert.strictEqual(actual, expected);
    });
});
