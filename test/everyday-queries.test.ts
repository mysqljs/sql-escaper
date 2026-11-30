import type { SqlValue } from '../src/index.ts';
import { Buffer } from 'node:buffer';
import { assert, describe, it } from 'poku';
import { escape, escapeId, format, raw } from '../src/index.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';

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
      const actual = format(sql, values);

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
    {
      name: 'two rows',
      sql: 'INSERT INTO t VALUES ?',
      values: [
        [
          [1, 'a'],
          [2, 'b'],
        ],
      ],
      expected: "INSERT INTO t VALUES (1, 'a'), (2, 'b')",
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
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should expand one object after SET and another after ON DUPLICATE KEY UPDATE', () => {
    const dataInsert = {
      aula: 'Math101',
      fecha: '2024-01-15',
      texto: 'Lesson content',
      tipo: 'lecture',
      imagen: 'image.png',
      file: 'notes.pdf',
    };
    const { aula, fecha, tipo, ...dataUpdate } = dataInsert;
    const sql = format(
      'INSERT INTO column SET ? ON DUPLICATE KEY UPDATE ?',
      [dataInsert, dataUpdate],
      false
    );

    assert.strictEqual(
      sql,
      "INSERT INTO column SET `aula` = 'Math101', `fecha` = '2024-01-15', `texto` = 'Lesson content', `tipo` = 'lecture', `imagen` = 'image.png', `file` = 'notes.pdf' ON DUPLICATE KEY UPDATE `texto` = 'Lesson content', `imagen` = 'image.png', `file` = 'notes.pdf'"
    );
  });
});

describe('Everyday queries: without stringifyObjects, an object in SET expands as mysqljs/mysql expands it', () => {
  it('should expand an object when format receives no third argument', () => {
    const sql = format('UPDATE t SET ?', [{ a: 1, b: 'x' }]);

    assert.strictEqual(sql, "UPDATE t SET `a` = 1, `b` = 'x'");
  });

  it('should expand an object when format receives an undefined stringifyObjects', () => {
    const sql = format('UPDATE t SET ?', [{ foo: 'bar' }], undefined);

    assert.strictEqual(sql, "UPDATE t SET `foo` = 'bar'");
  });

  it('should expand an object when escape receives an undefined stringifyObjects', () => {
    const result = escape({ a: 1 }, undefined);

    assert.strictEqual(result, '`a` = 1');
  });
});

describe('Everyday queries: an array bound to ?? becomes a list of identifiers', () => {
  const queries = [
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
      expected: 'SELECT `u`.`id`, `u`.`name` FROM users u',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should list ${name}`, () => {
      const actual = format(sql, values);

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
    const buffer = Buffer.alloc(0);

    assert.strictEqual(escape(buffer), "X''");
  });
});

describe('Everyday queries: a single value given instead of an array takes the first placeholder', () => {
  const queries = [
    {
      name: 'a number',
      sql: 'SELECT * FROM t WHERE id = ?',
      values: 42,
      expected: 'SELECT * FROM t WHERE id = 42',
    },
    {
      name: 'a string',
      sql: 'SELECT * FROM t WHERE name = ?',
      values: 'John',
      expected: "SELECT * FROM t WHERE name = 'John'",
    },
    {
      name: 'a boolean',
      sql: 'SELECT * FROM t WHERE active = ?',
      values: true,
      expected: 'SELECT * FROM t WHERE active = true',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind ${name} given alone`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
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
      const actual = format(sql, [date], false, timezone);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: edge numbers and the empty string are written as their SQL literal', () => {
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

  it('should write negative infinity as -Infinity', () => {
    assert.strictEqual(escape(Number.NEGATIVE_INFINITY), '-Infinity');
  });

  it('should write the largest safe integer in full', () => {
    const escaped = escape(Number.MAX_SAFE_INTEGER);
    const sql = format('SELECT * FROM t WHERE id = ?', [
      Number.MAX_SAFE_INTEGER,
    ]);

    assert.strictEqual(escaped, '9007199254740991');
    assert.strictEqual(sql, 'SELECT * FROM t WHERE id = 9007199254740991');
  });

  it('should write a number given in scientific notation as plain digits', () => {
    assert.strictEqual(escape(1e10), '10000000000');
    assert.strictEqual(escape(1.5e-5), '0.000015');
  });
});

describe('Everyday queries: text outside ASCII is written as given', () => {
  const queries = [
    {
      name: 'CJK characters',
      sql: 'INSERT INTO t (name) VALUES (?)',
      values: ['你好世界'],
      expected: "INSERT INTO t (name) VALUES ('你好世界')",
    },
    {
      name: 'a 4-byte emoji',
      sql: 'INSERT INTO t (content) VALUES (?)',
      values: ['Hello 🎉 World 🚀'],
      expected: "INSERT INTO t (content) VALUES ('Hello 🎉 World 🚀')",
    },
    {
      name: 'mixed scripts and symbols',
      sql: 'INSERT INTO t (text) VALUES (?)',
      values: ['Café ☕ naïve 日本語'],
      expected: "INSERT INTO t (text) VALUES ('Café ☕ naïve 日本語')",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name} as given`, () => {
      const actual = format(sql, values);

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
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Everyday queries: escapeId quotes any name it is given', () => {
  const identifiers = [
    { name: 'an empty name', value: '', expected: '``' },
    { name: 'the number zero', value: 0, expected: '`0`' },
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
      const actual = format(sql, values);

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
      name: 'a Set in SET, as a list',
      sql: 'UPDATE t SET ?',
      values: [new Set(['a', 'b'])],
      expected: "UPDATE t SET 'a', 'b'",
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
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should refuse an empty Map in SET, which has no column to set', () => {
    assert.throws(() => format('UPDATE t SET ?', [new Map()]), noColumnToSet);
  });
});
