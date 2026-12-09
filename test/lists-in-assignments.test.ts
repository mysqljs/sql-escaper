import type { EscapeOptions, SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { raw } from '../src/index.ts';
import { format } from './__utils__/format.ts';
import { listAsColumnValue } from './__utils__/listAsColumnValue.ts';
import { listsNotOneValue } from './__utils__/listsNotOneValue.ts';
import { listsOfOneValue } from './__utils__/listsOfOneValue.ts';

type Call = { sql: string; values: SqlValue[] };

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };
const twoValues: SqlValue = [1, 2];
const nestedPair: SqlValue = [[1, 2]];
const columnValue: Call = {
  sql: 'UPDATE t SET a = ? WHERE id = 1',
  values: [twoValues],
};

const assertRefused = ({ sql, values }: Call): void => {
  assert.throws(() => format(sql, values), listAsColumnValue);
};

describe('Lists in assignments: a list of zero or several values throws as the whole value of a column', () => {
  const assignments: {
    name: string;
    sql: string;
    values: (list: SqlValue) => SqlValue[];
  }[] = [
    {
      name: 'an UPDATE SET clause before WHERE',
      sql: 'UPDATE t SET a = ? WHERE id = 1',
      values: (list) => [list],
    },
    {
      name: 'an INSERT SET clause that ends the query',
      sql: 'INSERT INTO t SET a = ?',
      values: (list) => [list],
    },
    {
      name: 'an assignment before another',
      sql: 'UPDATE t SET a = ?, b = 2 WHERE id = 1',
      values: (list) => [list],
    },
    {
      name: 'an assignment after a string and a number',
      sql: "UPDATE t SET b = 'x', c = 2, a = ? WHERE id = 1",
      values: (list) => [list],
    },
    {
      name: 'an assignment after a function call',
      sql: 'UPDATE t SET b = COALESCE(c, 0), a = ? WHERE id = 1',
      values: (list) => [list],
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE a = ?',
      values: (list) => [list],
    },
    {
      name: 'an INSERT SET clause before ON DUPLICATE KEY UPDATE',
      sql: 'INSERT INTO t SET a = ? ON DUPLICATE KEY UPDATE b = 1',
      values: (list) => [list],
    },
    {
      name: 'a session SET statement before another statement',
      sql: 'SET @a = ?; SELECT @a',
      values: (list) => [list],
    },
    {
      name: 'a column bound to ??',
      sql: 'UPDATE t SET ?? = ? WHERE id = 1',
      values: (list) => ['a', list],
    },
    {
      name: 'an assignment with no space around =',
      sql: 'UPDATE t SET a=?',
      values: (list) => [list],
    },
    {
      name: 'an assignment across lines before ORDER BY',
      sql: 'UPDATE t\nSET a =\n\t?\nORDER BY id\nLIMIT 1',
      values: (list) => [list],
    },
    {
      name: 'an assignment after a comment',
      sql: 'UPDATE t SET /* the tags */ a = ? WHERE id = 1',
      values: (list) => [list],
    },
    {
      name: 'the SET clause of a second statement',
      sql: 'SET @a = 1; UPDATE t SET b = ?',
      values: (list) => [list],
    },
    {
      name: 'a SET clause after a row comparison in an earlier one',
      sql: 'SET @a = (1, 2) = ?; UPDATE t SET b = ?',
      values: (list) => [nestedPair, list],
    },
    {
      name: 'an assignment after a CAST to a character set',
      sql: 'UPDATE t SET c = CAST(? AS CHAR CHARACTER SET utf8mb4), a = ?',
      values: (list) => ['x', list],
    },
    {
      name: 'an assignment after raw SQL that ends the clause, since the query is read as written',
      sql: 'UPDATE t SET a = ?, b = ?',
      values: (list) => [raw('1 WHERE id = 1 ORDER BY a'), list],
    },
    {
      name: 'a SET before a dot and a quoted name, which stays the keyword',
      sql: 'SELECT set.`a` = ?, 1 FROM `set`',
      values: (list) => [list],
    },
    {
      name: 'a SET STATEMENT before FOR',
      sql: 'SET STATEMENT max_statement_time = ? FOR SELECT 1',
      values: (list) => [list],
    },
    {
      name: 'a user variable named set',
      sql: 'SET @set = ?',
      values: (list) => [list],
    },
    {
      name: 'a LOAD DATA SET clause on its own line',
      sql: "LOAD DATA INFILE 'data.csv' INTO TABLE t\nSET a = ?",
      values: (list) => [list],
    },
    {
      name: 'an UPDATE of a table whose name ends in r',
      sql: 'UPDATE user SET a = ?',
      values: (list) => [list],
    },
    {
      name: 'a SET clause on its own line after a subtraction',
      sql: 'SELECT 2 - 1;\nUPDATE t\nSET a = ?',
      values: (list) => [list],
    },
    {
      name: 'an assignment after a subquery that reads a column named set',
      sql: 'UPDATE t SET a = (SELECT u.set FROM u), b = ?',
      values: (list) => [list],
    },
    {
      name: 'an UPDATE SET clause before an executable comment',
      sql: 'UPDATE t SET a = ? WHERE id = 1 /*!99999 AND b = 2 */',
      values: (list) => [list],
    },
  ];

  for (const { name: assignment, sql, values } of assignments)
    for (const { name, list } of listsNotOneValue)
      it(`should throw for ${name} bound to ${assignment}`, () => {
        assert.throws(() => format(sql, values(list)), listAsColumnValue);
        assert.throws(
          () => format(sql, values(list), expandObjects),
          listAsColumnValue
        );
      });
});

describe('Lists in assignments: a list of one value sets its column to that value', () => {
  for (const { name, list, written } of listsOfOneValue)
    it(`should write ${name} bound to column = ? as that value, where a list of two values throws`, () => {
      const byDefault = format(columnValue.sql, [list]);
      const withExpandObjects = format(columnValue.sql, [list], expandObjects);

      assert.strictEqual(byDefault, `UPDATE t SET a = ${written} WHERE id = 1`);
      assert.strictEqual(
        withExpandObjects,
        `UPDATE t SET a = ${written} WHERE id = 1`
      );
      assertRefused(columnValue);
    });

  it('should write a list holding an object whose toSqlString the unsafe use writes, and refuse it without that use', () => {
    const list = [1, { toSqlString: () => 'b = 2' }];
    const written = format(columnValue.sql, [list], {
      unsafe: { toSqlString: true },
    });

    assert.strictEqual(written, 'UPDATE t SET a = 1, b = 2 WHERE id = 1');
    assertRefused({ sql: columnValue.sql, values: [list] });
  });
});

describe('Lists in assignments: a list is written where it is not the whole value of a column', () => {
  const joinedSet: Call = {
    sql: 'UPDATE u SET b = ?, c = 1',
    values: [twoValues],
  };
  const boundaries: {
    name: string;
    written: Call & { expected: string };
    refused: Call;
  }[] = [
    {
      name: 'inside a function call',
      written: {
        sql: 'UPDATE t SET a = COALESCE(?, 0) WHERE id = 1',
        values: [twoValues],
        expected: 'UPDATE t SET a = COALESCE(1, 2, 0) WHERE id = 1',
      },
      refused: columnValue,
    },
    {
      name: 'before an operator',
      written: {
        sql: 'UPDATE t SET a = ? = (1, 2) WHERE id = 1',
        values: [nestedPair],
        expected: 'UPDATE t SET a = (1, 2) = (1, 2) WHERE id = 1',
      },
      refused: { sql: 'UPDATE t SET a = ? WHERE id = 1', values: [nestedPair] },
    },
    {
      name: 'before IN',
      written: {
        sql: 'UPDATE t SET a = ? IN ((1, 2)) WHERE id = 1',
        values: [nestedPair],
        expected: 'UPDATE t SET a = (1, 2) IN ((1, 2)) WHERE id = 1',
      },
      refused: { sql: 'UPDATE t SET a = ? WHERE id = 1', values: [nestedPair] },
    },
    {
      name: 'after the second = of its assignment',
      written: {
        sql: 'UPDATE t SET a = (b, c) = ? WHERE id = 1',
        values: [nestedPair],
        expected: 'UPDATE t SET a = (b, c) = (1, 2) WHERE id = 1',
      },
      refused: { sql: 'UPDATE t SET a = ? WHERE id = 1', values: [nestedPair] },
    },
    {
      name: 'after WHERE ends the SET clause',
      written: {
        sql: 'UPDATE t SET a = 1 WHERE (b, c) = ?',
        values: [nestedPair],
        expected: 'UPDATE t SET a = 1 WHERE (b, c) = (1, 2)',
      },
      refused: { sql: 'UPDATE t SET a = 1, b = ?', values: [nestedPair] },
    },
    {
      name: 'in each condition after WHERE',
      written: {
        sql: 'UPDATE t SET a = 1 WHERE (b, c) = ? OR (d, e) = ?',
        values: [nestedPair, [[3, 4]]],
        expected: 'UPDATE t SET a = 1 WHERE (b, c) = (1, 2) OR (d, e) = (3, 4)',
      },
      refused: { sql: 'UPDATE t SET a = 1, b = ?', values: [nestedPair] },
    },
    {
      name: 'after ORDER BY ends the SET clause',
      written: {
        sql: 'UPDATE t SET a = 1 ORDER BY c = ?, b',
        values: [['x', 'y']],
        expected: "UPDATE t SET a = 1 ORDER BY c = 'x', 'y', b",
      },
      refused: { sql: 'UPDATE t SET a = 1, c = ?, b = 2', values: [twoValues] },
    },
    {
      name: 'in each placeholder after ORDER BY',
      written: {
        sql: 'UPDATE t SET a = 1 ORDER BY c = ?, c = ?',
        values: [
          ['x', 'y'],
          ['z', 'w'],
        ],
        expected: "UPDATE t SET a = 1 ORDER BY c = 'x', 'y', c = 'z', 'w'",
      },
      refused: { sql: 'UPDATE t SET a = 1, c = ?, b = 2', values: [twoValues] },
    },
    {
      name: 'in a SELECT after the statement with the SET clause',
      written: {
        sql: 'UPDATE t SET a = 1; SELECT b = ?, c FROM t',
        values: [twoValues],
        expected: 'UPDATE t SET a = 1; SELECT b = 1, 2, c FROM t',
      },
      refused: { sql: 'UPDATE t SET a = 1, b = ?', values: [twoValues] },
    },
    {
      name: 'after a SET column type that a parenthesis closes',
      written: {
        sql: "CREATE TEMPORARY TABLE x (s SET('a', 'b')) SELECT a = ?, b FROM t",
        values: [twoValues],
        expected:
          "CREATE TEMPORARY TABLE x (s SET('a', 'b')) SELECT a = 1, 2, b FROM t",
      },
      refused: { sql: 'UPDATE t SET a = ?, b = 2', values: [twoValues] },
    },
    {
      name: 'in a query with no SET clause',
      written: {
        sql: 'SELECT * FROM t WHERE (a, b) = ?',
        values: [nestedPair],
        expected: 'SELECT * FROM t WHERE (a, b) = (1, 2)',
      },
      refused: { sql: 'UPDATE t SET a = ?', values: [nestedPair] },
    },
    {
      name: 'in a statement after the one with the SET clause',
      written: {
        sql: 'SET @a = 1; SELECT * FROM t WHERE (a, b) = ?',
        values: [nestedPair],
        expected: 'SET @a = 1; SELECT * FROM t WHERE (a, b) = (1, 2)',
      },
      refused: { sql: 'SET @a = 1, @b = ?', values: [nestedPair] },
    },
    {
      name: 'in a statement before the one with the SET clause',
      written: {
        sql: 'SELECT * FROM t WHERE (a, b) = ?; UPDATE t SET c = 1',
        values: [nestedPair],
        expected: 'SELECT * FROM t WHERE (a, b) = (1, 2); UPDATE t SET c = 1',
      },
      refused: { sql: 'SELECT 1; UPDATE t SET c = ?', values: [nestedPair] },
    },
    {
      name: 'after a closing parenthesis before the =',
      written: {
        sql: 'UPDATE t SET (a, b) = ? WHERE id = 1',
        values: [nestedPair],
        expected: 'UPDATE t SET (a, b) = (1, 2) WHERE id = 1',
      },
      refused: { sql: 'UPDATE t SET a = ? WHERE id = 1', values: [nestedPair] },
    },
    {
      name: 'after a CHARACTER SET table option',
      written: {
        sql: 'CREATE TEMPORARY TABLE x CHARACTER SET utf8mb4 SELECT a = ?, b FROM t',
        values: [twoValues],
        expected:
          'CREATE TEMPORARY TABLE x CHARACTER SET utf8mb4 SELECT a = 1, 2, b FROM t',
      },
      refused: { sql: 'UPDATE t SET a = ?, b = 2', values: [twoValues] },
    },
    {
      name: 'after a CHAR SET table option',
      written: {
        sql: 'CREATE TEMPORARY TABLE x CHAR SET utf8mb4 SELECT a = ?, b FROM t',
        values: [twoValues],
        expected:
          'CREATE TEMPORARY TABLE x CHAR SET utf8mb4 SELECT a = 1, 2, b FROM t',
      },
      refused: { sql: 'UPDATE t SET a = ?, b = 2', values: [twoValues] },
    },
    {
      name: 'after a CHARACTER SET split by a comment',
      written: {
        sql: 'CREATE TEMPORARY TABLE x CHARACTER /* c */ SET utf8mb4 SELECT a = ?, b FROM t',
        values: [twoValues],
        expected:
          'CREATE TEMPORARY TABLE x CHARACTER /* c */ SET utf8mb4 SELECT a = 1, 2, b FROM t',
      },
      refused: { sql: 'UPDATE t SET a = ?, b = 2', values: [twoValues] },
    },
    {
      name: 'after a table named set qualifying a column',
      written: {
        sql: 'SELECT set.a = ?, set.b FROM `set`',
        values: [twoValues],
        expected: 'SELECT set.a = 1, 2, set.b FROM `set`',
      },
      refused: joinedSet,
    },
    {
      name: 'holding raw SQL',
      written: {
        sql: 'UPDATE t SET a = ? WHERE id = 1',
        values: [[1, raw('b = 2')]],
        expected: 'UPDATE t SET a = 1, b = 2 WHERE id = 1',
      },
      refused: columnValue,
    },
    {
      name: 'after an executable comment opens',
      written: {
        sql: 'UPDATE t SET /*!99999 a = ?, */ b = 2 WHERE id = 1',
        values: [twoValues],
        expected: 'UPDATE t SET /*!99999 a = 1, 2, */ b = 2 WHERE id = 1',
      },
      refused: {
        sql: 'UPDATE t SET a = ?, b = 2 WHERE id = 1',
        values: [twoValues],
      },
    },
    {
      name: 'after a SET qualified by a table name',
      written: {
        sql: 'SELECT u.set, b = ?, c FROM u',
        values: [twoValues],
        expected: 'SELECT u.set, b = 1, 2, c FROM u',
      },
      refused: joinedSet,
    },
    {
      name: 'after a user variable named set',
      written: {
        sql: 'SELECT @set, b = ?, c FROM u',
        values: [twoValues],
        expected: 'SELECT @set, b = 1, 2, c FROM u',
      },
      refused: joinedSet,
    },
    {
      name: 'after a name that ends in set after a $',
      written: {
        sql: 'SELECT $set, b = ?, c FROM u',
        values: [twoValues],
        expected: 'SELECT $set, b = 1, 2, c FROM u',
      },
      refused: joinedSet,
    },
    {
      name: 'after a name that starts with set before a $',
      written: {
        sql: 'SELECT set$, b = ?, c FROM u',
        values: [twoValues],
        expected: 'SELECT set$, b = 1, 2, c FROM u',
      },
      refused: joinedSet,
    },
    {
      name: 'after a name that ends in set after a letter past ASCII',
      written: {
        sql: 'SELECT éset, b = ?, c FROM u',
        values: [twoValues],
        expected: 'SELECT éset, b = 1, 2, c FROM u',
      },
      refused: joinedSet,
    },
    {
      name: 'after a name that starts with set before a letter past ASCII',
      written: {
        sql: 'SELECT setá, b = ?, c FROM u',
        values: [twoValues],
        expected: 'SELECT setá, b = 1, 2, c FROM u',
      },
      refused: joinedSet,
    },
  ];

  for (const { name, written, refused } of boundaries)
    it(`should write a list ${name}, where one bound to column = ? throws`, () => {
      const byDefault = format(written.sql, written.values);
      const withExpandObjects = format(
        written.sql,
        written.values,
        expandObjects
      );

      assert.strictEqual(byDefault, written.expected);
      assert.strictEqual(withExpandObjects, written.expected);
      assertRefused(refused);
    });
});
