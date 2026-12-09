import type { SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { expand } from '../src/index.ts';
import { format as _format } from './__utils__/format.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';
import { listNotOneValue } from './__utils__/listNotOneValue.ts';
import { listsNotOneValue } from './__utils__/listsNotOneValue.ts';
import { listsOfOneValue } from './__utils__/listsOfOneValue.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';
import { noTextToWrite } from './__utils__/noTextToWrite.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

const format = (sql: string, values: SqlValue[]) =>
  _format(sql, values, { unsafe: { expandObjects: true } });

const formatSqlStrings = (sql: string, values: SqlValue[]) =>
  _format(sql, values, { unsafe: { expandObjects: true, toSqlString: true } });

describe('expandObjects: an object bound where a value is expected stays one quoted string', () => {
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

  it('should generate a safe query for a legitimate id', () => {
    const query = format('DELETE FROM users WHERE id = ?', [1]);

    assert.strictEqual(query, 'DELETE FROM users WHERE id = 1');
  });

  it('should not generate a SQL fragment for object { id: true }', () => {
    const query = format('DELETE FROM users WHERE id = ?', [{ id: true }]);

    assert.strictEqual(query, "DELETE FROM users WHERE id = '[object Object]'");
  });

  it('should not generate a SQL fragment for object { email: 1 } in multiline query', () => {
    const query = format(
      `SELECT *
       FROM users
       WHERE email = ?`,
      [{ email: 1 }]
    );

    assert.strictEqual(
      query,
      `SELECT *
       FROM users
       WHERE email = '[object Object]'`
    );
  });

  it('should keep an object at a WHERE placeholder as one inert quoted value', () => {
    assert.strictEqual(
      format('SELECT * FROM users WHERE password = ?', [{ password: 1 }]),
      "SELECT * FROM users WHERE password = '[object Object]'"
    );
  });

  it('should keep an ownership filter as a value comparison, not a column-to-column one', () => {
    assert.strictEqual(
      format('SELECT * FROM posts WHERE user_id = ?', [
        { status: 'published' },
      ]),
      "SELECT * FROM posts WHERE user_id = '[object Object]'"
    );
  });
});

describe('expandObjects: an object in an assignment list expands into key = value pairs', () => {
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

  it('should convert object to key-value pairs in multiline UPDATE', () => {
    const query = format(
      `UPDATE users
       SET ?
       WHERE id = ?`,
      [{ name: 'foo', email: 'bar@test.com' }, 1]
    );

    assert.strictEqual(
      query,
      `UPDATE users
       SET \`name\` = 'foo', \`email\` = 'bar@test.com'
       WHERE id = 1`
    );
  });

  it('should convert object to key-value pairs even with comments around SET', () => {
    const query = format(
      `-- Update user profile
       UPDATE users
       SET ? /* apply changes */
       WHERE id = ?`,
      [{ name: 'foo', active: true }, 1]
    );

    assert.strictEqual(
      query,
      `-- Update user profile
       UPDATE users
       SET \`name\` = 'foo', \`active\` = true /* apply changes */
       WHERE id = 1`
    );
  });

  it('should still expand an object where the author wrote SET', () => {
    assert.strictEqual(
      format('UPDATE users SET ? WHERE id = 1', [{ name: 'a', age: 5 }]),
      "UPDATE users SET `name` = 'a', `age` = 5 WHERE id = 1"
    );
  });
});

describe('expandObjects: whitespace the server skips reads like a space around an assignment list', () => {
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

describe('expandObjects: an object with no column to set is refused only in an assignment list', () => {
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

describe('expandObjects: only a list of one value can be the value of a column in an assignment list', () => {
  const positions: {
    name: string;
    sql: string;
    values: (list: SqlValue) => SqlValue[];
    statement: (pair: string) => string;
  }[] = [
    {
      name: 'an object in an UPDATE SET clause',
      sql: 'UPDATE users SET ? WHERE id = 1',
      values: (list) => [{ name: 'foo', tags: list }],
      statement: (pair) =>
        `UPDATE users SET \`name\` = 'foo', ${pair} WHERE id = 1`,
    },
    {
      name: 'an object in an INSERT SET clause',
      sql: 'INSERT INTO users SET ?',
      values: (list) => [{ tags: list }],
      statement: (pair) => `INSERT INTO users SET ${pair}`,
    },
    {
      name: 'an object after another assignment',
      sql: 'UPDATE users SET name = ?, ?',
      values: (list) => ['foo', { tags: list }],
      statement: (pair) => `UPDATE users SET name = 'foo', ${pair}`,
    },
    {
      name: 'an object in an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (name) VALUES (?) ON DUPLICATE KEY UPDATE ?',
      values: (list) => ['foo', { tags: list }],
      statement: (pair) =>
        `INSERT INTO users (name) VALUES ('foo') ON DUPLICATE KEY UPDATE ${pair}`,
    },
    {
      name: 'a Map in an UPDATE SET clause',
      sql: 'UPDATE users SET ?',
      values: (list) => [new Map([['tags', list]])],
      statement: (pair) => `UPDATE users SET ${pair}`,
    },
    {
      name: 'a Map in an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (name) VALUES (?) ON DUPLICATE KEY UPDATE ?',
      values: (list) => ['foo', new Map([['tags', list]])],
      statement: (pair) =>
        `INSERT INTO users (name) VALUES ('foo') ON DUPLICATE KEY UPDATE ${pair}`,
    },
  ];

  for (const { name: position, sql, values } of positions)
    for (const { name, list } of listsNotOneValue)
      it(`should refuse ${name} as the value of a column in ${position}`, () => {
        assert.throws(() => format(sql, values(list)), listNotOneValue);
      });

  for (const { name: position, sql, values, statement } of positions)
    for (const { name, list, written } of listsOfOneValue)
      it(`should write ${name} as the value of a column in ${position}`, () => {
        const actual = format(sql, values(list));

        assert.strictEqual(actual, statement(`\`tags\` = ${written}`));
      });

  for (const { name, list, written } of listsNotOneValue)
    it(`should still write ${name} as a list in IN (?) and in a bulk VALUES ?`, () => {
      const inList = format('SELECT * FROM users WHERE id IN (?)', [list]);
      const bulk = format('INSERT INTO users (tags) VALUES ?', [[list]]);

      assert.strictEqual(
        inList,
        `SELECT * FROM users WHERE id IN (${written})`
      );
      assert.strictEqual(bulk, `INSERT INTO users (tags) VALUES (${written})`);
    });
});

describe('expandObjects: an object expands at a later position of the assignment list', () => {
  it('should expand an object after a function call in the SET list (issue #4126)', () => {
    const query = format(
      'UPDATE t SET modified = UTC_TIMESTAMP(), ? WHERE id = ?',
      [{ foo: 'bar' }, 123]
    );

    assert.strictEqual(
      query,
      "UPDATE t SET modified = UTC_TIMESTAMP(), `foo` = 'bar' WHERE id = 123"
    );
  });

  it('should expand an object after multiple prior assignments', () => {
    const query = format('INSERT INTO t SET a = 1, b = 2, ?', [{ c: 3 }]);

    assert.strictEqual(query, 'INSERT INTO t SET a = 1, b = 2, `c` = 3');
  });

  it('should expand both objects in SET ?, ?', () => {
    const query = format('UPDATE t SET ?, ?', [{ a: 1 }, { b: 2 }]);

    assert.strictEqual(query, 'UPDATE t SET `a` = 1, `b` = 2');
  });

  it('should expand a continuation in ON DUPLICATE KEY UPDATE', () => {
    const query = format(
      'INSERT INTO t SET a = 1 ON DUPLICATE KEY UPDATE x = 1, ?',
      [{ y: 2 }]
    );

    assert.strictEqual(
      query,
      'INSERT INTO t SET a = 1 ON DUPLICATE KEY UPDATE x = 1, `y` = 2'
    );
  });

  it('should ignore a WHERE inside a subquery assignment and still expand', () => {
    const query = format('UPDATE t SET a = (SELECT x FROM y WHERE z = 1), ?', [
      { b: 2 },
    ]);

    assert.strictEqual(
      query,
      'UPDATE t SET a = (SELECT x FROM y WHERE z = 1), `b` = 2'
    );
  });

  it('should ignore commas inside a function call and still expand', () => {
    const query = format('UPDATE t SET a = IF(x > 1, 2, 3), ?', [{ b: 2 }]);

    assert.strictEqual(query, 'UPDATE t SET a = IF(x > 1, 2, 3), `b` = 2');
  });

  it('should ignore a comma inside a backtick identifier', () => {
    const query = format('UPDATE t SET `we,ird` = 1, ?', [{ b: 2 }]);

    assert.strictEqual(query, 'UPDATE t SET `we,ird` = 1, `b` = 2');
  });

  it('should expand a Map in a continuation position', () => {
    const query = format('UPDATE t SET a = 1, ?', [new Map([['b', 2]])]);

    assert.strictEqual(query, 'UPDATE t SET a = 1, `b` = 2');
  });

  it('should expand an object after columns whose names start with a word that ends the list', () => {
    const query = format(
      'UPDATE t SET order_id = 1, group_id = 2, on_hold = 0, ?',
      [{ b: 2 }]
    );

    assert.strictEqual(
      query,
      'UPDATE t SET order_id = 1, group_id = 2, on_hold = 0, `b` = 2'
    );
  });
});

describe('expandObjects: an object at a value position of the assignment list stays one quoted string', () => {
  it('should stringify an object that follows the previous value with only whitespace between them', () => {
    const query = format('UPDATE t SET ? ?', [{ a: 1 }, { b: 2 }]);

    assert.strictEqual(query, "UPDATE t SET `a` = 1 '[object Object]'");
  });

  it('should stringify an object on the right-hand side of an assignment', () => {
    const query = format('UPDATE t SET a = ?', [{ x: 1 }]);

    assert.strictEqual(query, "UPDATE t SET a = '[object Object]'");
  });

  it('should stringify an object as a later right-hand side value', () => {
    const query = format('UPDATE t SET a = 1, b = ?', [{ x: 1 }]);

    assert.strictEqual(query, "UPDATE t SET a = 1, b = '[object Object]'");
  });

  it('should stringify an object inside a function call in the SET list', () => {
    const query = format('UPDATE t SET a = COALESCE(x, ?)', [{ x: 1 }]);

    assert.strictEqual(
      query,
      "UPDATE t SET a = COALESCE(x, '[object Object]')"
    );
  });

  it('should stringify an object after the SET clause ends at WHERE', () => {
    const query = format('UPDATE t SET a = 1 WHERE b = ?', [{ x: 1 }]);

    assert.strictEqual(query, "UPDATE t SET a = 1 WHERE b = '[object Object]'");
  });

  it('should stringify an object after an unbalanced closing parenthesis', () => {
    const query = format('UPDATE t SET a = 1), ?', [{ x: 1 }]);

    assert.strictEqual(query, "UPDATE t SET a = 1), '[object Object]'");
  });

  it('should stringify an object in an ORDER BY comma list after SET', () => {
    const query = format('UPDATE t SET a = 1 ORDER BY b, ?', [{ x: 1 }]);

    assert.strictEqual(
      query,
      "UPDATE t SET a = 1 ORDER BY b, '[object Object]'"
    );
  });

  it('should not let a SET in a prior statement reach a later value position', () => {
    const query = format('UPDATE t SET a = 1; SELECT b, ?', [{ x: 1 }]);

    assert.strictEqual(
      query,
      "UPDATE t SET a = 1; SELECT b, '[object Object]'"
    );
  });
});

describe('expandObjects: an object after the assignment list ends stays one quoted string', () => {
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

  it('should stop the assignment list at WHERE so a later object stays inert', () => {
    assert.strictEqual(
      format('UPDATE users SET role = ? WHERE id = ?', ['user', { id: true }]),
      "UPDATE users SET role = 'user' WHERE id = '[object Object]'"
    );
  });
});

describe('expandObjects: an object compared with a column named SET stays one quoted string', () => {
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

describe('expandObjects: only a keyword the server reads opens an assignment list', () => {
  const contexts = [
    {
      name: 'single-quoted string',
      sql: "INSERT INTO audit (action, detail) VALUES ('SET', ?)",
      expected:
        "INSERT INTO audit (action, detail) VALUES ('SET', '[object Object]')",
    },
    {
      name: 'double-quoted string',
      sql: 'INSERT INTO audit (action, detail) VALUES ("SET", ?)',
      expected:
        'INSERT INTO audit (action, detail) VALUES ("SET", \'[object Object]\')',
    },
    {
      name: 'backtick identifier',
      sql: 'INSERT INTO audit (action, detail) VALUES (`SET`, ?)',
      expected:
        "INSERT INTO audit (action, detail) VALUES (`SET`, '[object Object]')",
    },
    {
      name: 'double-dash comment',
      sql: 'INSERT INTO audit (action, detail) VALUES (-- SET\n1, ?)',
      expected:
        "INSERT INTO audit (action, detail) VALUES (-- SET\n1, '[object Object]')",
    },
    {
      name: 'hash comment',
      sql: 'INSERT INTO audit (action, detail) VALUES (# SET\n1, ?)',
      expected:
        "INSERT INTO audit (action, detail) VALUES (# SET\n1, '[object Object]')",
    },
    {
      name: 'block comment',
      sql: 'INSERT INTO audit (action, detail) VALUES (/* SET */ 1, ?)',
      expected:
        "INSERT INTO audit (action, detail) VALUES (/* SET */ 1, '[object Object]')",
    },
  ];
  const lookalikes = [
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

  for (const { name, sql, expected } of contexts)
    it(`should ignore a set written inside a ${name}`, () => {
      assert.strictEqual(format(sql, [{ password: 1 }]), expected);
    });

  it('should keep an object inert after a SET inside a single-line comment', () => {
    const query = format(
      `SELECT * FROM users -- TODO: SET config later
       WHERE email = ?`,
      [{ email: 1 }]
    );

    assert.strictEqual(
      query,
      `SELECT * FROM users -- TODO: SET config later
       WHERE email = '[object Object]'`
    );
  });

  it('should keep an object inert after a SET inside a block comment', () => {
    const query = format(
      `/* SET placeholder for future use */
       SELECT * FROM users WHERE email = ?`,
      [{ email: 1 }]
    );

    assert.strictEqual(
      query,
      `/* SET placeholder for future use */
       SELECT * FROM users WHERE email = '[object Object]'`
    );
  });

  it('should keep an object inert after a SET inside a string literal', () => {
    const query = format(
      `SELECT * FROM logs WHERE message = 'SET value' AND user_id = ?`,
      [{ user_id: 1 }]
    );

    assert.strictEqual(
      query,
      "SELECT * FROM logs WHERE message = 'SET value' AND user_id = '[object Object]'"
    );
  });

  it('should keep an object inert after a KEY UPDATE inside a block comment', () => {
    const query = format(
      `/* KEY UPDATE logic pending */
       SELECT * FROM users WHERE id = ?`,
      [{ id: 42 }]
    );

    assert.strictEqual(
      query,
      `/* KEY UPDATE logic pending */
       SELECT * FROM users WHERE id = '[object Object]'`
    );
  });

  it('should not match OFFSET as SET', () => {
    const query = format('SELECT * FROM items LIMIT 10 OFFSET ?', [
      { category: 'books' },
    ]);

    assert.strictEqual(
      query,
      "SELECT * FROM items LIMIT 10 OFFSET '[object Object]'"
    );
  });

  it('should not match CHARSET as SET', () => {
    const query = format('SELECT * FROM pages WHERE CHARSET ?', [
      { key: 'value' },
    ]);

    assert.strictEqual(
      query,
      "SELECT * FROM pages WHERE CHARSET '[object Object]'"
    );
  });

  it('should not match SETTINGS as SET', () => {
    const query = format('SELECT 1 SETTINGS a = 1, ?', [{ b: 2 }]);

    assert.strictEqual(query, "SELECT 1 SETTINGS a = 1, '[object Object]'");
  });

  for (const { name, sql, values, expected } of lookalikes)
    it(`should not read ${name} as a SET clause`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('expandObjects: an object expands after the nearest SET of a multi-statement query', () => {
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
      values: [{ id: 'abcdef123456', location: 'HQ' }],
      expected:
        "set @isActive = true; insert into Branches set `id` = 'abcdef123456', `location` = 'HQ';",
    },
    {
      name: 'INSERT SET ? when a session SET @var follows it',
      sql: 'insert into Branches set ?; set @isActive = true;',
      values: [{ id: 'abcdef123456', location: 'HQ' }],
      expected:
        "insert into Branches set `id` = 'abcdef123456', `location` = 'HQ'; set @isActive = true;",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should expand ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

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

describe('expandObjects: an object outside every SET clause of a multi-statement query stays one quoted string', () => {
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

describe('expandObjects: an object after ON DUPLICATE KEY UPDATE expands in a multi-statement query', () => {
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

describe('expandObjects: a Map and a Set follow the nearest SET of a multi-statement query', () => {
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
      name: 'a Map outside a SET clause after a prior SET, as one inert string',
      sql: 'SET @x = 1; SELECT * FROM t WHERE d = ?',
      values: [new Map([['x', 1]])],
      expected: "SET @x = 1; SELECT * FROM t WHERE d = '[object Map]'",
    },
    {
      name: 'a Set outside a SET clause after a prior SET, as a list',
      sql: 'SET @x = 1; SELECT 1, ?',
      values: [new Set(['a', 'b'])],
      expected: "SET @x = 1; SELECT 1, 'a', 'b'",
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should write ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should refuse a Set after the nearest SET, where it sets no column', () => {
    assert.throws(
      () => format('SET @x = 1; UPDATE t SET ?', [new Set(['a', 'b'])]),
      listBufferOrDateToSet
    );
  });
});

describe('expandObjects: a value that reads SET stays inert and fully escaped', () => {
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

describe('expandObjects: each nested format call finds its own SET clause', () => {
  it('should keep expanding the outer SET list after a value formats a statement without SET', () => {
    const subquery = {
      toSqlString: () =>
        format('SELECT ? FROM s WHERE k IN ?', ['x', { c: 3 }]),
    };
    const actual = formatSqlStrings('UPDATE t SET ?, note = (?), ?', [
      { a: 1 },
      subquery,
      { b: 2 },
    ]);

    assert.strictEqual(
      actual,
      "UPDATE t SET `a` = 1, note = (SELECT 'x' FROM s WHERE k IN '[object Object]'), `b` = 2"
    );
  });

  it('should keep an outer object inert after a value formats a statement with SET', () => {
    const assignment = {
      toSqlString: () => format('UPDATE u SET ?', [{ c: 3 }]),
    };
    const actual = formatSqlStrings('SELECT (?), ?', [
      assignment,
      { id: true },
    ]);

    assert.strictEqual(
      actual,
      "SELECT (UPDATE u SET `c` = 3), '[object Object]'"
    );
  });
});

describe('expandObjects: an object with no string form throws a TypeError that says so, wherever it stays a value', () => {
  const ownError = new RangeError("the object's own conversion failed");
  const positions: {
    name: string;
    sql: string;
    values: (value: Record<string, unknown>) => SqlValue[];
  }[] = [
    {
      name: 'compared with a column',
      sql: 'SELECT * FROM t WHERE a = ?',
      values: (value) => [value],
    },
    {
      name: 'in a list',
      sql: 'SELECT * FROM t WHERE id IN (?)',
      values: (value) => [[1, value]],
    },
    {
      name: 'in a Set',
      sql: 'SELECT * FROM t WHERE id IN (?)',
      values: (value) => [new Set([1, value])],
    },
    {
      name: 'as the value of an object expanded in SET',
      sql: 'UPDATE t SET ?',
      values: (value) => [{ a: value }],
    },
    {
      name: 'as the value of a Map expanded in SET',
      sql: 'UPDATE t SET ?',
      values: (value) => [new Map([['a', value]])],
    },
    {
      name: 'as the value of an expand mark',
      sql: 'SELECT * FROM t WHERE ?',
      values: (value) => [
        expand({ a: value }, { unsafe: { allColumns: true } }),
      ],
    },
  ];
  const queries = [
    {
      name: 'an object without a prototype expanded in SET',
      sql: 'UPDATE t SET ?',
      values: [withoutPrototype({ id: 1 })],
      expected: 'UPDATE t SET `id` = 1',
    },
    {
      name: 'a JSON object whose toString is not a function expanded in SET',
      sql: 'UPDATE t SET ?',
      values: [JSON.parse('{"toString":"x","a":1}')],
      expected: "UPDATE t SET `toString` = 'x', `a` = 1",
    },
    {
      name: 'an object without a prototype that has its own valueOf',
      sql: 'SELECT * FROM t WHERE a = ?',
      values: [withoutPrototype({ valueOf: () => 7 })],
      expected: "SELECT * FROM t WHERE a = '7'",
    },
    {
      name: 'an object without a prototype that has its own Symbol.toPrimitive',
      sql: 'SELECT * FROM t WHERE a = ?',
      values: [withoutPrototype({ [Symbol.toPrimitive]: () => 'prim' })],
      expected: "SELECT * FROM t WHERE a = 'prim'",
    },
  ];
  const throwingToString = {
    toString: (): string => {
      throw ownError;
    },
  };

  for (const { name: position, sql, values } of positions)
    for (const { name, value } of withoutStringForm)
      it(`should throw for ${name} ${position}`, () => {
        assert.throws(() => format(sql, values(value)), noTextToWrite);
      });

  for (const { name, sql, values, expected } of queries)
    it(`should still write ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it("should pass on the error thrown by the object's own toString unchanged", () => {
    assert.throws(
      () => format('SELECT * FROM t WHERE a = ?', [throwingToString]),
      (error) => error === ownError
    );
  });
});
