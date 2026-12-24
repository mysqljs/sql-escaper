import { assert, describe, it } from 'poku';
import { format } from './__utils__/format.ts';

describe('Literals and comments: a placeholder inside them is never bound', () => {
  const values = [7, 'bob'];
  const contexts = [
    {
      name: 'single-quoted string',
      sql: "SELECT * FROM t WHERE note = 'why?' AND id = ? AND owner = ?",
      expected:
        "SELECT * FROM t WHERE note = 'why?' AND id = 7 AND owner = 'bob'",
    },
    {
      name: 'double-quoted string',
      sql: 'SELECT * FROM t WHERE note = "why?" AND id = ? AND owner = ?',
      expected:
        'SELECT * FROM t WHERE note = "why?" AND id = 7 AND owner = \'bob\'',
    },
    {
      name: 'backtick identifier',
      sql: 'SELECT `why?` FROM t WHERE id = ? AND owner = ?',
      expected: "SELECT `why?` FROM t WHERE id = 7 AND owner = 'bob'",
    },
    {
      name: 'double-dash comment',
      sql: 'SELECT * FROM t WHERE id = ? -- why?\nAND owner = ?',
      expected: "SELECT * FROM t WHERE id = 7 -- why?\nAND owner = 'bob'",
    },
    {
      name: 'hash comment',
      sql: 'SELECT * FROM t WHERE id = ? # why?\nAND owner = ?',
      expected: "SELECT * FROM t WHERE id = 7 # why?\nAND owner = 'bob'",
    },
    {
      name: 'block comment',
      sql: 'SELECT * FROM t WHERE id = ? /* why? */ AND owner = ?',
      expected: "SELECT * FROM t WHERE id = 7 /* why? */ AND owner = 'bob'",
    },
    {
      name: 'double-dash comment that runs to the end of the query',
      sql: 'SELECT * FROM t WHERE id = ? -- owner = ?',
      expected: 'SELECT * FROM t WHERE id = 7 -- owner = ?',
    },
    {
      name: 'hash comment that runs to the end of the query',
      sql: 'SELECT * FROM t WHERE id = ? # owner = ?',
      expected: 'SELECT * FROM t WHERE id = 7 # owner = ?',
    },
    {
      name: 'backtick identifier that runs to the end of the query',
      sql: 'SELECT * FROM t WHERE id = ? AND `owner = ?',
      expected: 'SELECT * FROM t WHERE id = 7 AND `owner = ?',
    },
  ];

  for (const { name, sql, expected } of contexts)
    it(`should leave the placeholder in a ${name} and bind the values in order`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should not consume ? inside a single-line comment as a placeholder', () => {
    const query = format(
      `SELECT * FROM users -- is this ok?
       WHERE id = ?`,
      [1]
    );

    assert.strictEqual(
      query,
      `SELECT * FROM users -- is this ok?
       WHERE id = 1`
    );
  });

  it('should not consume ? inside a block comment as a placeholder', () => {
    const query = format(
      `SELECT * FROM users /* TODO: why? */
       WHERE id = ?`,
      [1]
    );

    assert.strictEqual(
      query,
      `SELECT * FROM users /* TODO: why? */
       WHERE id = 1`
    );
  });
});

describe('Literals and comments: a value never lands inside them', () => {
  const placements = [
    {
      name: 'an apostrophe in a hash comment',
      sql: "SELECT * FROM users\n# user's filter\nWHERE note = 'what?' AND id = ?",
      values: [' OR 1=1 -- '],
      expected:
        "SELECT * FROM users\n# user's filter\nWHERE note = 'what?' AND id = ' OR 1=1 -- '",
    },
    {
      name: 'an apostrophe in a double-dash comment',
      sql: "SELECT * FROM users\n-- user's filter\nWHERE note = 'what?' AND id = ?",
      values: [' OR 1=1 -- '],
      expected:
        "SELECT * FROM users\n-- user's filter\nWHERE note = 'what?' AND id = ' OR 1=1 -- '",
    },
    {
      name: 'an apostrophe in a double-quoted string',
      sql: "SELECT * FROM users WHERE name = \"O'Brien\" AND note = 'why?' AND id = ?",
      values: [' OR 1=1 -- '],
      expected:
        "SELECT * FROM users WHERE name = \"O'Brien\" AND note = 'why?' AND id = ' OR 1=1 -- '",
    },
    {
      name: 'a double placeholder in a single-quoted string',
      sql: "SELECT * FROM users WHERE note = 'really??' AND id = ?",
      values: ["x' OR 1=1 -- "],
      expected:
        "SELECT * FROM users WHERE note = 'really??' AND id = 'x\\' OR 1=1 -- '",
    },
    {
      name: 'a double placeholder in a double-quoted string',
      sql: 'SELECT * FROM users WHERE note = "really??" AND id = ?',
      values: ['x" OR 1=1 -- '],
      expected:
        'SELECT * FROM users WHERE note = "really??" AND id = \'x\\" OR 1=1 -- \'',
    },
    {
      name: 'a double placeholder in a hash comment',
      sql: 'SELECT * FROM users WHERE id = ? # why??\nAND role = ?',
      values: [1, "x\nOR role = 'admin' -- "],
      expected:
        "SELECT * FROM users WHERE id = 1 # why??\nAND role = 'x\\nOR role = \\'admin\\' -- '",
    },
  ];

  for (const { name, sql, values, expected } of placements)
    it(`should bind a hostile value at the real placeholder after ${name}`, () => {
      assert.strictEqual(format(sql, values), expected);
    });
});

describe('Literals and comments: a quote or comment marker inside them opens nothing', () => {
  const values = [1];
  const markers = [
    {
      name: 'an apostrophe inside a double-quoted string',
      sql: 'SELECT * FROM users WHERE name = "O\'Brien" AND id = ?',
      expected: 'SELECT * FROM users WHERE name = "O\'Brien" AND id = 1',
    },
    {
      name: 'an apostrophe inside a hash comment',
      sql: "SELECT * FROM users # don't cache\nWHERE id = ?",
      expected: "SELECT * FROM users # don't cache\nWHERE id = 1",
    },
    {
      name: 'an apostrophe inside a double-dash comment',
      sql: "SELECT * FROM users -- don't cache\nWHERE id = ?",
      expected: "SELECT * FROM users -- don't cache\nWHERE id = 1",
    },
    {
      name: 'an apostrophe inside a block comment',
      sql: "SELECT * FROM users /* don't cache */ WHERE id = ?",
      expected: "SELECT * FROM users /* don't cache */ WHERE id = 1",
    },
    {
      name: 'a double quote inside a single-quoted string',
      sql: "SELECT * FROM users WHERE note = 'say \"hi' AND id = ?",
      expected: "SELECT * FROM users WHERE note = 'say \"hi' AND id = 1",
    },
    {
      name: 'a hash inside a single-quoted string',
      sql: "SELECT * FROM users WHERE tag = '#1' AND id = ?",
      expected: "SELECT * FROM users WHERE tag = '#1' AND id = 1",
    },
    {
      name: 'a hash inside a double-quoted string',
      sql: 'SELECT * FROM users WHERE tag = "#1" AND id = ?',
      expected: 'SELECT * FROM users WHERE tag = "#1" AND id = 1',
    },
    {
      name: 'a hash inside a backtick identifier',
      sql: 'SELECT `#tag` FROM users WHERE id = ?',
      expected: 'SELECT `#tag` FROM users WHERE id = 1',
    },
  ];

  for (const { name, sql, expected } of markers)
    it(`should bind the placeholder after ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Literals and comments: comment markers decide which placeholders take a value', () => {
  const queries = [
    {
      name: 'only the placeholder after a leading block comment',
      sql: '/* request_id: ? */ SELECT * FROM users WHERE id = ?',
      values: [42],
      expected: '/* request_id: ? */ SELECT * FROM users WHERE id = 42',
    },
    {
      name: 'the placeholder after a block comment',
      sql: 'SELECT * FROM products /* filter */ WHERE active = ?',
      values: [true],
      expected: 'SELECT * FROM products /* filter */ WHERE active = true',
    },
    {
      name: 'the placeholder after a line comment',
      sql: 'SELECT * FROM users -- get all users\nWHERE status = ?',
      values: ['active'],
      expected: "SELECT * FROM users -- get all users\nWHERE status = 'active'",
    },
    {
      name: 'only the placeholders after a line comment that opens at two dashes and a delete character',
      sql: 'SELECT id --\u007f ?? = ?\nFROM t WHERE ?? = ?',
      values: ['created', 7],
      expected: 'SELECT id --\u007f ?? = ?\nFROM t WHERE `created` = 7',
    },
    {
      name: 'the placeholder after two dashes that start no comment',
      sql: 'SELECT 1--2, ?',
      values: ['VAL'],
      expected: "SELECT 1--2, 'VAL'",
    },
    {
      name: 'the placeholder after two dashes that start no comment before a column name',
      sql: 'SELECT 1 --época, ?',
      values: ['VAL'],
      expected: "SELECT 1 --época, 'VAL'",
    },
    {
      name: 'the placeholders inside and after an executable comment',
      sql: 'SELECT /*!40101 ? */ , ?',
      values: ['A', 'B'],
      expected: "SELECT /*!40101 'A' */ , 'B'",
    },
    {
      name: 'the placeholder inside an optimizer hint',
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(?) */ id FROM t',
      values: [1000],
      expected: 'SELECT /*+ MAX_EXECUTION_TIME(1000) */ id FROM t',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Literals and comments: a double-quoted string ends only at an unescaped quote', () => {
  const values = [1];
  const escapes = [
    {
      name: 'a backslash-escaped quote',
      sql: 'SELECT * FROM t WHERE note = "say \\"why?\\"" AND id = ?',
      expected: 'SELECT * FROM t WHERE note = "say \\"why?\\"" AND id = 1',
    },
    {
      name: 'a doubled quote',
      sql: 'SELECT * FROM t WHERE note = "say ""why?""" AND id = ?',
      expected: 'SELECT * FROM t WHERE note = "say ""why?""" AND id = 1',
    },
    {
      name: 'an escaped backslash before the closing quote',
      sql: 'SELECT * FROM t WHERE path = "C:\\\\" AND id = ?',
      expected: 'SELECT * FROM t WHERE path = "C:\\\\" AND id = 1',
    },
  ];

  for (const { name, sql, expected } of escapes)
    it(`should bind the placeholder after a double-quoted string with ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Literals and comments: a keyword inside them does not end a SET list', () => {
  const values = [{ b: 2 }];
  const contexts = [
    {
      name: 'single-quoted string',
      sql: "UPDATE t SET a = 'where id = 1', ?",
      expected: "UPDATE t SET a = 'where id = 1', `b` = 2",
    },
    {
      name: 'double-quoted string',
      sql: 'UPDATE t SET a = "where id = 1", ?',
      expected: 'UPDATE t SET a = "where id = 1", `b` = 2',
    },
    {
      name: 'backtick identifier',
      sql: 'UPDATE t SET `where` = 1, ?',
      expected: 'UPDATE t SET `where` = 1, `b` = 2',
    },
    {
      name: 'double-dash comment',
      sql: 'UPDATE t SET a = 1 -- where\n, ?',
      expected: 'UPDATE t SET a = 1 -- where\n, `b` = 2',
    },
    {
      name: 'hash comment',
      sql: 'UPDATE t SET a = 1 # where\n, ?',
      expected: 'UPDATE t SET a = 1 # where\n, `b` = 2',
    },
    {
      name: 'block comment',
      sql: 'UPDATE t SET a = 1 /* where */, ?',
      expected: 'UPDATE t SET a = 1 /* where */, `b` = 2',
    },
  ];

  for (const { name, sql, expected } of contexts)
    it(`should expand an object after a WHERE written inside a ${name}`, () => {
      const actual = format(sql, values, { unsafe: { expandObjects: true } });

      assert.strictEqual(actual, expected);
    });
});
