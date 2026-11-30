import type { PositionalQuery, SqlMode, SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { format, raw, toPositional } from '../src/index.ts';
import { commentDelimiterAt } from './__utils__/commentDelimiterAt.ts';
import { divergentCommentEndAt } from './__utils__/divergentCommentEndAt.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';
import { joinedCommentAt } from './__utils__/joinedCommentAt.ts';
import { overlappingCommentEndAt } from './__utils__/overlappingCommentEndAt.ts';
import { overlappingCommentStartAt } from './__utils__/overlappingCommentStartAt.ts';

const injection = '*/ OR 1=1 -- ';

describe('Nested comments: a value after a */ that servers read as the end of different comments is rejected', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    position: number;
  }[] = [
    {
      name: 'an empty array whose / would close a comment that a server running both nested comments already ended',
      sql: 'SELECT /*!40101 1 /*!40101 2 */ 3 */?*2 WHERE id = ?',
      values: [[], injection],
      position: 29,
    },
    {
      name: 'an empty array that would let a later value rewrite an UPDATE for every row',
      sql: 'UPDATE accounts SET balance = balance /*!40101 * 1 /*!40101 * 1 */ * 1 */?*2 WHERE id = ?',
      values: [[], '*/ 2 WHERE 1=1 -- '],
      position: 64,
    },
    {
      name: 'empty raw SQL between the nested comments and *',
      sql: 'SELECT /*!40101 1 /*!40101 2 */ 3 */?*2 WHERE id = ?',
      values: [raw(''), injection],
      position: 29,
    },
    {
      name: 'a string, which lands outside the comments on one server and inside them on another',
      sql: 'SELECT /*!40101 1 /*!40101 2 */ 3 */, ?',
      values: ['x'],
      position: 29,
    },
    {
      name: 'a value after a versioned comment nested in a running one, which MySQL runs and MariaDB skips',
      sql: 'SELECT /*! /*!50700 1 */ 2 */, ?',
      values: ['x'],
      position: 22,
    },
    {
      name: 'a value after a versioned comment nested in a MariaDB executable comment',
      sql: 'SELECT /*M! /*!50700 1 */ 2 */, ?',
      values: ['x'],
      position: 23,
    },
    {
      name: 'a value after a plain comment nested in a MariaDB executable comment, which MySQL ends at that */',
      sql: 'SELECT /*M! /* c */ 1 */, ?',
      values: ['x'],
      position: 17,
    },
    {
      name: 'a value after a comment nested in a skipped versioned one, whose */ also ends the outer comment on a server that runs it',
      sql: 'SELECT 3+/*!99999 /*! x */ 5+ */?*2 WHERE id = ?',
      values: [[], injection],
      position: 24,
    },
    {
      name: 'an empty array under noBackslashEscapes',
      sql: 'SELECT /*!40101 1 /*!40101 2 */ 3 */?*2 WHERE id = ?',
      values: [[], injection],
      sqlMode: { noBackslashEscapes: true },
      position: 29,
    },
    {
      name: 'a string after a double-quoted identifier under ansiQuotes',
      sql: 'SELECT /*!40101 "a" /*!40101 2 */ 3 */, ?',
      values: ['x'],
      sqlMode: { ansiQuotes: true },
      position: 31,
    },
  ];

  for (const { name, sql, values, sqlMode, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values, false, 'local', sqlMode),
        divergentCommentEndAt(position)
      );
    });
});

describe('Nested comments: a running executable comment nested in another one ends with it', () => {
  it('should reject an empty array after a second */, which no server reads as the end of a comment', () => {
    assert.throws(
      () => format('SELECT /*! /*! 1 */ 2 */?*2 WHERE id = ?', [[], injection]),
      joinedCommentAt(24)
    );
  });

  it('should still check a value after the first */ as one inside a comment', () => {
    assert.throws(
      () => format('SELECT /*! /*! 1 */ , ?', ['*/']),
      commentDelimiterAt(22)
    );
  });

  it('should bind the values on each side of the first */', () => {
    const actual = format('SELECT /*! /*! ? */ , ?', ['a', 'b']);

    assert.strictEqual(actual, "SELECT /*! /*! 'a' */ , 'b'");
  });
});

describe('Nested comments: a skipped versioned comment nests exactly one level', () => {
  it('should reject an empty array after the */ that ends the outer comment, since two nested openers take one level', () => {
    assert.throws(
      () =>
        format('SELECT 3+/*!99999 /*! /* x */ 5+ */ 4 */?*2 WHERE id = ?', [
          [],
          injection,
        ]),
      joinedCommentAt(40)
    );
  });

  it('should reject a /* in a string after the nested level ends, which opens another level', () => {
    assert.throws(
      () => format("SELECT 1 /*!99999 /*! /**/ '/*', ? */", ['x']),
      hiddenCommentDelimiterAt('/*', 28)
    );
  });
});

describe('Nested comments: a placeholder after */* that ends a comment is never dropped', () => {
  const rejected = [
    {
      name: 'a nested running comment',
      sql: 'SELECT /*! /*! ? */*, ?',
      position: 17,
    },
    {
      name: 'a single executable comment',
      sql: 'SELECT /*! ? */*, ?',
      position: 13,
    },
    {
      name: 'a MariaDB executable comment holding an executable comment',
      sql: 'SELECT /*M! /*! ? */*, ?',
      position: 18,
    },
    {
      name: 'a MariaDB executable comment holding an optimizer hint',
      sql: 'SELECT /*M! /*+ ? */*, ?',
      position: 18,
    },
  ];
  const converted: {
    name: string;
    sql: string;
    values: object;
    expected: PositionalQuery;
  }[] = [
    {
      name: 'a nested running comment',
      sql: 'SELECT /*! /*! :a */*, :b',
      values: { a: 1, b: 2 },
      expected: { sql: 'SELECT /*! /*! ? */*, ?', values: [1, 2] },
    },
    {
      name: 'a single executable comment',
      sql: 'SELECT /*! :a */*, :b',
      values: { a: 1, b: 2 },
      expected: { sql: 'SELECT /*! ? */*, ?', values: [1, 2] },
    },
    {
      name: 'a MariaDB executable comment holding an optimizer hint',
      sql: 'SELECT /*M! /*+ :a */*, :b',
      values: { a: 1, b: 2 },
      expected: { sql: 'SELECT /*M! /*+ ? */*, ?', values: [1, 2] },
    },
    {
      name: 'question marks',
      sql: 'SELECT /*! ? */*, ?',
      values: ['A', 'B'],
      expected: { sql: 'SELECT /*! ? */*, ?', values: ['A', 'B'] },
    },
    {
      name: 'an optimizer hint right before *',
      sql: 'SELECT /*+ BKA(t) */* FROM t WHERE id = :id',
      values: { id: 7 },
      expected: {
        sql: 'SELECT /*+ BKA(t) */* FROM t WHERE id = ?',
        values: [7],
      },
    },
  ];

  for (const { name, sql, position } of rejected)
    it(`should reject the value for a placeholder after ${name}`, () => {
      assert.throws(
        () => format(sql, ['a', 'b']),
        overlappingCommentEndAt(position)
      );
    });

  it('should reject the value for a placeholder after an optimizer hint right before *', () => {
    assert.throws(
      () => format('SELECT /*+ BKA(t) */* FROM t WHERE id = ?', [7]),
      overlappingCommentEndAt(18)
    );
  });

  for (const { name, sql, values, expected } of converted)
    it(`should convert the placeholder after ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, expected);
    });

  it('should keep converting a name inside an executable comment after a quote that a server reads as a string', () => {
    const actual = toPositional(
      "SELECT 1 /*!40101 + 0 */* ' */ /*!40101 :a */",
      { a: 1 }
    );

    assert.deepStrictEqual(actual, {
      sql: "SELECT 1 /*!40101 + 0 */* ' */ /*!40101 ? */",
      values: [1],
    });
  });

  it('should keep a name in the comment that a */* ending no comment opens', () => {
    const actual = toPositional('SELECT /*!40101 1 */, 2*/*c :x */3, :y', {
      x: 1,
      y: 2,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*!40101 1 */, 2*/*c :x */3, ?',
      values: [2],
    });
  });
});

describe('Nested comments: /*/ that ends a comment which does not nest is rejected', () => {
  const cases = [
    {
      name: 'an empty array after an optimizer hint that /*/ ends',
      sql: 'SELECT /*+ a /*/ b */?*2 WHERE id = ?',
      values: [[], injection],
      position: 13,
    },
    {
      name: 'a value after a MariaDB executable comment that MySQL ends at /*/',
      sql: 'SELECT /*M! a /*/ b */ 1, ?',
      values: ['x'],
      position: 14,
    },
    {
      name: 'a value for a placeholder right after /*/, which a server reads as SQL',
      sql: 'SELECT /*+ a /*/ ? */ 1',
      values: ['x'],
      position: 13,
    },
  ];
  const converted = [
    {
      name: 'an optimizer hint',
      sql: 'SELECT /*+ a /*/ :b */ 1',
      expected: { sql: 'SELECT /*+ a /*/ ? */ 1', values: [2] },
    },
    {
      name: 'a MariaDB executable comment, which MySQL ends there',
      sql: 'SELECT /*M! a /*/ :b */ 1',
      expected: { sql: 'SELECT /*M! a /*/ ? */ 1', values: [2] },
    },
  ];

  for (const { name, sql, values, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values),
        overlappingCommentStartAt(position)
      );
    });

  for (const { name, sql, expected } of converted)
    it(`should convert the name right after /*/ in ${name}`, () => {
      const actual = toPositional(sql, { b: 2 });

      assert.deepStrictEqual(actual, expected);
    });

  it('should keep a name after /*/ that only ends a level nested in a skipped comment', () => {
    const actual = toPositional('SELECT /*!99999 /*! /*/ :b */ 1 */', {
      b: 2,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*!99999 /*! /*/ :b */ 1 */',
      values: [],
    });
  });
});

describe('Nested comments: executable comments without nesting keep their placeholders', () => {
  const formatted = [
    {
      name: 'a single executable comment',
      sql: 'SELECT /*!40101 SQL_NO_CACHE */ * FROM t WHERE id = ?',
      values: [7],
      expected: 'SELECT /*!40101 SQL_NO_CACHE */ * FROM t WHERE id = 7',
    },
    {
      name: 'the executable comments mysqldump writes',
      sql: '/*!40101 SET NAMES utf8mb4 */;\n/*!40014 SET UNIQUE_CHECKS=0 */;\nINSERT INTO t VALUES (?, ?);',
      values: ['a', 1],
      expected:
        "/*!40101 SET NAMES utf8mb4 */;\n/*!40014 SET UNIQUE_CHECKS=0 */;\nINSERT INTO t VALUES ('a', 1);",
    },
    {
      name: 'an optimizer hint followed by values',
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(1000) */ * FROM t WHERE id = ? AND name = ?',
      values: [1, 'x'],
      expected:
        "SELECT /*+ MAX_EXECUTION_TIME(1000) */ * FROM t WHERE id = 1 AND name = 'x'",
    },
    {
      name: 'sequential executable comments',
      sql: 'SELECT /*!40101 1 */ + /*!50503 2 */ + /*M! 3 */ + ?',
      values: [4],
      expected: 'SELECT /*!40101 1 */ + /*!50503 2 */ + /*M! 3 */ + 4',
    },
    {
      name: 'a MariaDB executable comment that every server ends right before *',
      sql: 'SELECT /*M! STRAIGHT_JOIN */* FROM t WHERE id = ?',
      values: [7],
      expected: 'SELECT /*M! STRAIGHT_JOIN */* FROM t WHERE id = 7',
    },
  ];

  for (const { name, sql, values, expected } of formatted)
    it(`should bind the values after ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});
