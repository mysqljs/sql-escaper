import type { PositionalQuery, SqlMode, SqlValue } from '../src/index.ts';
import type { CommentDelimiter } from './__utils__/hiddenCommentDelimiterAt.ts';
import { assert, describe, it } from 'poku';
import { expand, raw, toPositional } from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { commentDelimiterAt } from './__utils__/commentDelimiterAt.ts';
import { divergentCommentEndAt } from './__utils__/divergentCommentEndAt.ts';
import { dollarQuotedCommentDelimiterAt } from './__utils__/dollarQuotedCommentDelimiterAt.ts';
import { format } from './__utils__/format.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';
import { missingValuesAt } from './__utils__/missingValuesAt.ts';
import { overlappingCommentEndAt } from './__utils__/overlappingCommentEndAt.ts';
import { overlappingCommentStartAt } from './__utils__/overlappingCommentStartAt.ts';
import { placeholderAfterDollarQuotedTextAt } from './__utils__/placeholderAfterDollarQuotedTextAt.ts';
import { placeholderInDollarQuotedTextAt } from './__utils__/placeholderInDollarQuotedTextAt.ts';
import { placeholderInPlainMariaDbCommentAt } from './__utils__/placeholderInPlainMariaDbCommentAt.ts';
import { placeholderInVersionAt } from './__utils__/placeholderInVersionAt.ts';
import { skippedPlaceholderAt } from './__utils__/skippedPlaceholderAt.ts';

const breakout = '*/, 2 AS injected /*';
const noBackslashEscapes: SqlMode = { noBackslashEscapes: true };
const hintsEndedInStrings = "0 /*!99999 1 /*+ '*/' */* 2 , ".repeat(10_000);

describe('Executable comments: a value that would end or nest the comment is rejected', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    toSqlString?: true;
    position: number;
  }[] = [
    {
      name: 'a string inside a versioned comment',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: [breakout],
      position: 20,
    },
    {
      name: 'a string that opens a nested comment',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: ['/*'],
      position: 20,
    },
    {
      name: 'a string inside a comment without a version',
      sql: 'SELECT 1 /*! , ? */',
      values: [breakout],
      position: 15,
    },
    {
      name: 'a string inside an optimizer hint',
      sql: 'SELECT /*+ ? */ 1',
      values: [breakout],
      position: 11,
    },
    {
      name: 'an identifier',
      sql: 'SELECT 1 /*!99999 , ?? */',
      values: [breakout],
      position: 20,
    },
    {
      name: 'an object key in a SET clause',
      sql: 'UPDATE t /*!99999 SET ? */',
      values: [{ 'name*/': 1 }],
      position: 22,
    },
    {
      name: 'an object value in a SET clause',
      sql: 'UPDATE t /*!99999 SET ? */',
      values: [{ name: breakout }],
      position: 22,
    },
    {
      name: 'an object marked by expand',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: [expand({ name: breakout }, { unsafe: { allColumns: true } })],
      position: 20,
    },
    {
      name: 'an array element',
      sql: 'SELECT * FROM t /*!99999 WHERE id IN (?) */',
      values: [[1, breakout]],
      position: 38,
    },
    {
      name: 'a nested array element',
      sql: 'SELECT * FROM t /*!99999 WHERE id IN (?) */',
      values: [[[1, breakout]]],
      position: 38,
    },
    {
      name: 'raw SQL',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: [raw(breakout)],
      position: 20,
    },
    {
      name: 'the text of toSqlString',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: [{ toSqlString: () => '/*' }],
      toSqlString: true,
      position: 20,
    },
    {
      name: 'raw SQL that completes */ with the asterisk before it',
      sql: 'SELECT 1 /*!99999 , 2*? */',
      values: [raw('/ 3')],
      position: 22,
    },
    {
      name: 'an empty array that joins the asterisk and slash around it',
      sql: 'SELECT 1 /*!99999 , *?/ */',
      values: [[]],
      position: 21,
    },
    {
      name: 'a second value after a safe first one',
      sql: 'SELECT 1 /*!99999 , ?, ? */',
      values: ['x', breakout],
      position: 23,
    },
    {
      name: 'a string inside a versioned comment that opens right after *',
      sql: 'SELECT 2*/*!99999 , ? */',
      values: [breakout],
      position: 20,
    },
    {
      name: 'a string under noBackslashEscapes',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: [breakout],
      sqlMode: noBackslashEscapes,
      position: 20,
    },
    {
      name: 'a string with a backslash under noBackslashEscapes',
      sql: 'SELECT 1 /*!99999 , ? */',
      values: ['\\*/'],
      sqlMode: noBackslashEscapes,
      position: 20,
    },
    {
      name: 'a string after a double-quoted identifier under ansiQuotes',
      sql: 'SELECT 1 /*!99999 , "a", ? */',
      values: [breakout],
      sqlMode: { ansiQuotes: true },
      position: 25,
    },
  ];

  for (const { name, sql, values, sqlMode, toSqlString, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () =>
          format(sql, values, {
            unsafe: { expandObjects: true, toSqlString },
            sqlMode,
          }),
        commentDelimiterAt(position)
      );
    });
});

describe('Executable comments: values that keep the comment intact are bound', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    expected: string;
  }[] = [
    {
      name: 'values outside the comment that hold comment delimiters',
      sql: 'SELECT ? /*!99999 , 1 */, ?',
      values: ['*/', '/*'],
      expected: "SELECT '*/' /*!99999 , 1 */, '/*'",
    },
    {
      name: 'safe values inside the comment',
      sql: 'SELECT 1 /*!99999 , ?, ?, ? */',
      values: ['* / *', 42, raw('NOW()')],
      expected: "SELECT 1 /*!99999 , '* / *', 42, NOW() */",
    },
    {
      name: 'a number inside an optimizer hint',
      sql: 'SELECT /*+ SET_VAR(sort_buffer_size = ?) */ 1',
      values: [16384],
      expected: 'SELECT /*+ SET_VAR(sort_buffer_size = 16384) */ 1',
    },
    {
      name: 'a placeholder after the comment closes',
      sql: 'SELECT 1 /*!99999 , ? */, ?',
      values: ['x', breakout],
      expected: "SELECT 1 /*!99999 , 'x' */, '*/, 2 AS injected /*'",
    },
    {
      name: 'a placeholder after an empty comment',
      sql: 'SELECT 1 /*!*/, ?',
      values: [breakout],
      expected: "SELECT 1 /*!*/, '*/, 2 AS injected /*'",
    },
    {
      name: 'the placeholders around a plain comment nested in the comment',
      sql: 'SELECT 1 /*!99999 /* ? */ , ? */, ?',
      values: ['x', breakout],
      expected: "SELECT 1 /*!99999 /* ? */ , 'x' */, '*/, 2 AS injected /*'",
    },
    {
      name: 'the placeholders around a string that holds */ in the comment',
      sql: "SELECT 1 /*! '*/', ? */, ?",
      values: ['x', breakout],
      expected: "SELECT 1 /*! '*/', 'x' */, '*/, 2 AS injected /*'",
    },
    {
      name: 'the values after a single executable comment',
      sql: 'SELECT /*!40101 SQL_NO_CACHE */ * FROM t WHERE id = ?',
      values: [7],
      expected: 'SELECT /*!40101 SQL_NO_CACHE */ * FROM t WHERE id = 7',
    },
    {
      name: 'the values after the executable comments mysqldump writes',
      sql: '/*!40101 SET NAMES utf8mb4 */;\n/*!40014 SET UNIQUE_CHECKS=0 */;\nINSERT INTO t VALUES (?, ?);',
      values: ['a', 1],
      expected:
        "/*!40101 SET NAMES utf8mb4 */;\n/*!40014 SET UNIQUE_CHECKS=0 */;\nINSERT INTO t VALUES ('a', 1);",
    },
    {
      name: 'the values after an optimizer hint followed by values',
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(1000) */ * FROM t WHERE id = ? AND name = ?',
      values: [1, 'x'],
      expected:
        "SELECT /*+ MAX_EXECUTION_TIME(1000) */ * FROM t WHERE id = 1 AND name = 'x'",
    },
    {
      name: 'the values after sequential executable comments',
      sql: 'SELECT /*!40101 1 */ + /*!50503 2 */ + /*M! 3 */ + ?',
      values: [4],
      expected: 'SELECT /*!40101 1 */ + /*!50503 2 */ + /*M! 3 */ + 4',
    },
    {
      name: 'a placeholder after the comment under noBackslashEscapes',
      sql: 'SELECT 1 /*!99999 , ? */, ?',
      values: ['x', 'a*/'],
      sqlMode: noBackslashEscapes,
      expected: "SELECT 1 /*!99999 , 'x' */, 'a*/'",
    },
    {
      name: 'a placeholder after a MariaDB executable comment closes',
      sql: 'SELECT 1 /*M! , ? */, ?',
      values: ['x', breakout],
      expected: "SELECT 1 /*M! , 'x' */, '*/, 2 AS injected /*'",
    },
  ];

  for (const { name, sql, values, sqlMode, expected } of cases)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values, {
        unsafe: { expandObjects: true },
        sqlMode,
      });

      assert.strictEqual(actual, expected);
    });
});

describe('Executable comments: a delimiter hidden in the query rejects the placeholders after it', () => {
  const cases: {
    name: string;
    sql: string;
    sqlMode?: SqlMode;
    delimiter: CommentDelimiter;
    position: number;
  }[] = [
    {
      name: '*/ in a string, before a placeholder in the comment',
      sql: "SELECT 1 /*!99999 '*/', ? */",
      delimiter: '*/',
      position: 19,
    },
    {
      name: '*/ in a string, before a placeholder after the comment',
      sql: "SELECT 1 /*!99999 '*/' */, ?",
      delimiter: '*/',
      position: 19,
    },
    {
      name: '/* in a string, which a skipped versioned comment nests',
      sql: "SELECT 1 /*!99999 '/*' */, ?",
      delimiter: '/*',
      position: 19,
    },
    {
      name: '*/ in a double-quoted string',
      sql: 'SELECT 1 /*!99999 "*/", ? */',
      delimiter: '*/',
      position: 19,
    },
    {
      name: '*/ in a backtick identifier',
      sql: 'SELECT 1 /*!99999 `*/`, ? */',
      delimiter: '*/',
      position: 19,
    },
    {
      name: '*/ in a hash comment',
      sql: 'SELECT 1 /*!99999 # */\n, ? */',
      delimiter: '*/',
      position: 20,
    },
    {
      name: '*/ in a double-dash comment',
      sql: 'SELECT 1 /*!99999 -- */\n, ? */',
      delimiter: '*/',
      position: 21,
    },
    {
      name: '/* in a hash comment',
      sql: 'SELECT 1 /*!99999 # /*\n */, ?',
      delimiter: '/*',
      position: 20,
    },
    {
      name: '*/ in a string inside a six-digit versioned comment',
      sql: "SELECT 1 /*!999999 '*/', ? */",
      delimiter: '*/',
      position: 20,
    },
    {
      name: '*/ in a string inside an optimizer hint',
      sql: "SELECT /*+ '*/', ? */",
      delimiter: '*/',
      position: 12,
    },
    {
      name: '*/ in a hash comment inside an optimizer hint',
      sql: 'SELECT /*+ # */\n ? */',
      delimiter: '*/',
      position: 13,
    },
    {
      name: '/* in a string inside a versioned comment nested in another executable comment',
      sql: "SELECT 1 /*! /*!99999 '/*' */ , ? */",
      delimiter: '/*',
      position: 23,
    },
    {
      name: '*/ in a string inside a comment nested in a versioned one',
      sql: "SELECT 1 /*!99999 /*!2 'a*/b' */ , ? */",
      delimiter: '*/',
      position: 25,
    },
    {
      name: '*/ in a string inside an optimizer hint nested in an executable comment',
      sql: "SELECT 1 /*! /*+ '*/' */ , ? */",
      delimiter: '*/',
      position: 18,
    },
    {
      name: '*/ in a string inside a reversed comment, before a placeholder in the comment',
      sql: "SELECT /*!!50000 , '*/ ' , ? , '*/' */ , 1",
      delimiter: '*/',
      position: 20,
    },
    {
      name: '*/ in a string inside a reversed comment, before a placeholder after the comment',
      sql: "SELECT 1 /*!!99999 '*/' */, ?",
      delimiter: '*/',
      position: 20,
    },
    {
      name: '/* in a string, which a skipped reversed comment nests',
      sql: "SELECT 1 /*!!99999 '/*' */, ?",
      delimiter: '/*',
      position: 20,
    },
    {
      name: '*/ in a string inside a reversed comment with a six-digit version',
      sql: "SELECT 1 /*!!999999 '*/', ? */",
      delimiter: '*/',
      position: 21,
    },
    {
      name: '/* in a string inside a reversed comment nested in another executable comment',
      sql: "SELECT 1 /*! /*!!99999 '/*' */ , ? */",
      delimiter: '/*',
      position: 24,
    },
    {
      name: '*/ in a string inside a comment nested in a reversed one',
      sql: "SELECT 1 /*!!99999 /*!2 'a*/b' */ , ? */",
      delimiter: '*/',
      position: 26,
    },
    {
      name: '*/ in a string under noBackslashEscapes',
      sql: "SELECT 1 /*!99999 '*/', ? */",
      sqlMode: noBackslashEscapes,
      delimiter: '*/',
      position: 19,
    },
    {
      name: '*/ in a double-quoted identifier under ansiQuotes',
      sql: 'SELECT 1 /*!99999 "*/", ? */',
      sqlMode: { ansiQuotes: true },
      delimiter: '*/',
      position: 19,
    },
  ];

  for (const { name, sql, sqlMode, delimiter, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, ['x'], { sqlMode }),
        hiddenCommentDelimiterAt(delimiter, position)
      );
    });
});

describe('Executable comments: delimiters that every server reads the same way are accepted', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'a placeholder before a */ string in the comment',
      sql: "SELECT ?, 1 /*!99999 , '*/' */",
      values: ['x'],
      expected: "SELECT 'x', 1 /*!99999 , '*/' */",
    },
    {
      name: 'a placeholder in the comment before a */ string',
      sql: "SELECT 1 /*!99999 , ?, '*/' */",
      values: ['x'],
      expected: "SELECT 1 /*!99999 , 'x', '*/' */",
    },
    {
      name: 'a /* string inside an optimizer hint, which never nests',
      sql: "SELECT 1 /*+ '/*' */, ?",
      values: ['x'],
      expected: "SELECT 1 /*+ '/*' */, 'x'",
    },
    {
      name: 'a /* hash comment inside an optimizer hint',
      sql: 'SELECT /*+ # /*\n */ ?',
      values: [1],
      expected: 'SELECT /*+ # /*\n */ 1',
    },
    {
      name: 'a /* string in a versioned comment nested in an optimizer hint',
      sql: "SELECT 1 /*+ /*!99999 '/*' */ , ? */, ?",
      values: ['x', 'y'],
      expected: "SELECT 1 /*+ /*!99999 '/*' */ , 'x' */, 'y'",
    },
    {
      name: 'a plain comment nested in an optimizer hint',
      sql: 'SELECT 1 /*+ /* x */ , ? */, ?',
      values: ['x', 'y'],
      expected: "SELECT 1 /*+ /* x */ , 'x' */, 'y'",
    },
    {
      name: 'a */ string after /*! with four digits, which is not a version',
      sql: "SELECT /*!1234 , '*/', ? */",
      values: ['x'],
      expected: "SELECT /*!1234 , '*/', 'x' */",
    },
    {
      name: 'strings that hold delimiters outside any executable comment',
      sql: "SELECT '*/', '/*', ? /*!99999 , 1 */",
      values: ['x'],
      expected: "SELECT '*/', '/*', 'x' /*!99999 , 1 */",
    },
  ];

  for (const { name, sql, values, expected } of cases)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Executable comments: a placeholder in the version is rejected', () => {
  const rejected = [
    {
      name: 'a number that completes the version and turns a later string into SQL',
      sql: "SELECT * FROM users WHERE id = /*!9999? '*/' + ? */",
      values: [9, 'OR 1=1 -- '],
      position: 38,
    },
    {
      name: 'a number that writes the whole version',
      sql: 'SELECT * FROM users WHERE id > 0 /*!? AND id = 1 */',
      values: [99999],
      position: 36,
    },
    {
      name: 'a number that adds a sixth digit to the version',
      sql: 'SELECT * FROM users /*!10000? WHERE id = 1 */',
      values: [0],
      position: 28,
    },
    {
      name: 'a number that writes the whole version of a comment after a plain comment',
      sql: 'SELECT * FROM users /* note */ WHERE id > 0 /*!? AND id = 1 */',
      values: [99999],
      position: 47,
    },
    {
      name: 'a number written before the version digits',
      sql: 'SELECT 1 /*!?0000 + 1 */',
      values: [1],
      position: 12,
    },
    {
      name: 'an identifier',
      sql: 'SELECT 1 /*!9999?? */',
      values: ['x'],
      position: 16,
    },
    {
      name: 'a string, which cannot change the version but still sits in it',
      sql: 'SELECT 1 /*!9999? */',
      values: ['9'],
      position: 16,
    },
    {
      name: 'the version of a comment nested in another executable comment',
      sql: 'SELECT 1 /*!40101 /*!9999? */ */',
      values: [9],
      position: 25,
    },
    {
      name: 'a number that completes the version of a reversed comment',
      sql: "SELECT * FROM users WHERE id = /*!!9999? '*/' + ? */",
      values: [9, 'a'],
      position: 39,
    },
    {
      name: 'a number that writes the whole version of a reversed comment',
      sql: 'SELECT * FROM users WHERE id > 0 /*!!? AND id = 1 */',
      values: [99999],
      position: 37,
    },
    {
      name: 'a number that adds a sixth digit to the version of a reversed comment',
      sql: 'SELECT * FROM users /*!!10000? WHERE id = 1 */',
      values: [0],
      position: 29,
    },
    {
      name: 'the version of a reversed comment nested in another executable comment',
      sql: 'SELECT 1 /*!40101 /*!!9999? */ */',
      values: [9],
      position: 26,
    },
  ];
  const bound = [
    {
      name: 'a placeholder that a space separates from the version',
      sql: 'SELECT * FROM users WHERE id > 0 /*!40101 AND id = ? */',
      values: [1],
      expected: 'SELECT * FROM users WHERE id > 0 /*!40101 AND id = 1 */',
    },
    {
      name: 'a placeholder right after an optimizer hint opens, since a hint has no version',
      sql: 'SELECT /*+? */ 1',
      values: [5],
      expected: 'SELECT /*+5 */ 1',
    },
  ];

  for (const { name, sql, values, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values),
        placeholderInVersionAt(position)
      );
    });

  for (const { name, sql, values, expected } of bound)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Executable comments: a placeholder after */* that ends a comment is never dropped', () => {
  const rejected = [
    {
      name: 'a value that a server reads as SQL after a quote that format reads as commented out',
      sql: "SELECT * FROM users WHERE id = 1 /*!40101 + 0 */* ' */ /*!40101 ? */",
      values: [' OR 1=1 -- '],
      position: 46,
    },
    {
      name: 'a value written right after the comment ends',
      sql: 'SELECT 1 /*!99999 + 0 */*!?',
      values: ['*/'],
      position: 22,
    },
    {
      name: 'a value that would land on the placeholder after the one a server reads',
      sql: 'SELECT 1 /*!40101 + 0 */* ?, 2 */, ?',
      values: [1, 2],
      position: 22,
    },
    {
      name: 'the end of an optimizer hint',
      sql: 'SELECT 2 /*+ BKA(t) */*3 /* note */, ?',
      values: [1],
      position: 20,
    },
    {
      name: 'the end of a comment nested in another executable comment',
      sql: 'SELECT 1 /*!40101 /*!40101 2 */* 3 */, ?',
      values: [1],
      position: 29,
    },
    {
      name: 'the value for a placeholder after a nested running comment',
      sql: 'SELECT /*! /*! ? */*, ?',
      values: ['a', 'b'],
      position: 17,
    },
    {
      name: 'the value for a placeholder after a single executable comment',
      sql: 'SELECT /*! ? */*, ?',
      values: ['a', 'b'],
      position: 13,
    },
    {
      name: 'the value for a placeholder after a MariaDB executable comment holding an executable comment',
      sql: 'SELECT /*M! /*! ? */*, ?',
      values: ['a', 'b'],
      position: 18,
    },
    {
      name: 'the value for a placeholder after a MariaDB executable comment holding an optimizer hint',
      sql: 'SELECT /*M! /*+ ? */*, ?',
      values: ['a', 'b'],
      position: 18,
    },
    {
      name: 'the value for a placeholder after an optimizer hint right before *',
      sql: 'SELECT /*+ BKA(t) */* FROM t WHERE id = ?',
      values: [7],
      position: 18,
    },
    {
      name: 'the value for a placeholder after a */* that ends a comment a server opened at an earlier */*',
      sql: 'SELECT /*M! /*+ BKA(t) */* 1 */* 2 */* ?',
      values: [7],
      position: 23,
    },
    {
      name: 'the value for a placeholder after a */* that only format reads as the end of a comment, which every server ended before it',
      sql: 'SELECT /*! /*! 1 */ 2 */* 3 */, ?',
      values: [7],
      position: 22,
    },
  ];
  const bound = [
    {
      name: 'a space between the end of the comment and *',
      sql: 'SELECT 1 /*!40101 + 0 */ * ?',
      values: [2],
      expected: 'SELECT 1 /*!40101 + 0 */ * 2',
    },
    {
      name: '*/* that ends no executable comment',
      sql: 'SELECT 1 /*!40101 , 2 */, 2*/*c*/3, ?',
      values: ['x'],
      expected: "SELECT 1 /*!40101 , 2 */, 2*/*c*/3, 'x'",
    },
    {
      name: '*/* that ends no comment, before an executable comment',
      sql: 'SELECT 2*/*c*/3, /*!40101 ? */',
      values: ['x'],
      expected: "SELECT 2*/*c*/3, /*!40101 'x' */",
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
  const rejectedInToPositional = [
    {
      name: 'a */* that ends a comment a server opened at an earlier */*, where another server opens one',
      sql: 'SELECT /*M! /*+ BKA(t) */* 1 */* 2 */* :id',
      position: 29,
    },
    {
      name: 'a */* after which MySQL reads a comment where MariaDB reads SQL',
      sql: 'SELECT 0 /*M! /* a */ , :a */* , :id',
      position: 27,
    },
  ];

  for (const { name, sql, values, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values),
        overlappingCommentEndAt(position)
      );
    });

  for (const { name, sql, values, expected } of bound)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  for (const { name, sql, values, expected } of converted)
    it(`should convert the placeholder after ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, expected);
    });

  for (const { name, sql, position } of rejectedInToPositional)
    it(`should reject in toPositional a name after ${name}`, () => {
      assert.throws(
        () => toPositional(sql, { a: 1, id: 7 }),
        overlappingCommentEndAt(position)
      );
    });

  it('should reject in toPositional a name inside an executable comment after a quote that a server reads as a string, since only format reads the name after */*', () => {
    assert.throws(
      () =>
        toPositional("SELECT 1 /*!40101 + 0 */* ' */ /*!40101 :a */", {
          a: 1,
        }),
      overlappingCommentEndAt(22)
    );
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

  it('should keep a name after /*/ inside the executable comment that */*! opens for a server already reading SQL', () => {
    const actual = toPositional('SELECT /*! /*M! 1 */ 2 */*! 3 /*/ :id', {
      id: 7,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*! /*M! 1 */ 2 */*! 3 /*/ :id',
      values: [],
    });
  });

  it('should convert a name after */* and a later name that format reads in the order of the query', () => {
    const actual = toPositional('SELECT /*!40101 1 */* :a /* note */, :b', {
      a: 1,
      b: 2,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*!40101 1 */* ? /* note */, ?',
      values: [1, 2],
    });
  });
});

describe('Executable comments: a placeholder that a server reads as SQL after a hidden */ is never dropped', () => {
  const rejected: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    delimiter: CommentDelimiter;
    position: number;
  }[] = [
    {
      name: 'a value left for a placeholder in a string after the */ it holds',
      sql: "SELECT 1 /*!99999 '*/, ? -- ' */",
      values: ['x'],
      delimiter: '*/',
      position: 19,
    },
    {
      name: 'a value left for a placeholder in a hash comment after the */ it holds',
      sql: 'SELECT 1 /*!99999 # */, ?\n */',
      values: ['x'],
      delimiter: '*/',
      position: 20,
    },
    {
      name: 'a value left for a placeholder in a double-dash comment after the */ it holds',
      sql: 'SELECT 1 /*!99999 -- */, ?\n */',
      values: ['x'],
      delimiter: '*/',
      position: 21,
    },
    {
      name: 'a value left for a placeholder in a backtick identifier after the */ it holds',
      sql: 'SELECT 1 /*!99999 `*/?` */',
      values: ['x'],
      delimiter: '*/',
      position: 19,
    },
    {
      name: 'a value left for a placeholder in a string inside an optimizer hint',
      sql: "SELECT /*+ QB_NAME('*/?') */ 1",
      values: ['x'],
      delimiter: '*/',
      position: 20,
    },
    {
      name: 'a value left for an identifier placeholder in a string after the */ it holds',
      sql: "SELECT 1 /*!99999 '*/, ?? -- ' */",
      values: ['x'],
      delimiter: '*/',
      position: 19,
    },
    {
      name: 'a value left for a placeholder in a string inside a MariaDB executable comment, which MySQL skips',
      sql: "SELECT 1 /*M! '*/, ? -- ' */",
      values: ['x'],
      delimiter: '*/',
      position: 15,
    },
    {
      name: 'the value left after the placeholder before the comment',
      sql: "SELECT ? /*!99999 '*/, ? -- ' */",
      values: ['a', 'b'],
      delimiter: '*/',
      position: 19,
    },
    {
      name: 'a value for a placeholder that format reads after the comment, when one in a string precedes it',
      sql: "SELECT /*!40101 '*/?' */ ?",
      values: [1],
      delimiter: '*/',
      position: 17,
    },
    {
      name: 'a value left for a placeholder after a /* string in the comment, since a server that skips the comment ends it only at a */ in a later string',
      sql: "SELECT 1 /*!99999 '/*' */ '*/ ?'",
      values: ['x'],
      delimiter: '/*',
      position: 19,
    },
    {
      name: 'a value left for a placeholder in a string after a versioned comment nested in a running one',
      sql: "SELECT /*! 1 /*!99999 '*/, ? -- ' */ */",
      values: ['x'],
      delimiter: '*/',
      position: 23,
    },
    {
      name: 'a value left for a placeholder after a second hidden */, once the first one ended only the nested level of a skipped comment',
      sql: "SELECT 1 /*!99999 /*! '*/' '*/?' */ */",
      values: ['x'],
      delimiter: '*/',
      position: 23,
    },
    {
      name: 'a value left for a placeholder in a string after the */ it holds, inside a reversed comment',
      sql: "SELECT 1 /*!!99999 '*/, ? -- ' */",
      values: ['x'],
      delimiter: '*/',
      position: 20,
    },
    {
      name: 'a value for a placeholder that format reads after a reversed comment, when one in a string precedes it',
      sql: "SELECT /*!!40101 '*/?' */ ?",
      values: [1],
      delimiter: '*/',
      position: 18,
    },
    {
      name: 'a value left for a placeholder after a /* string in a reversed comment, since a server that skips the comment ends it only at a */ in a later string',
      sql: "SELECT 1 /*!!99999 '/*' */ '*/ ?'",
      values: ['x'],
      delimiter: '/*',
      position: 20,
    },
    {
      name: 'a value left for a placeholder in a string after a reversed comment nested in a running one',
      sql: "SELECT /*! 1 /*!!99999 '*/, ? -- ' */ */",
      values: ['x'],
      delimiter: '*/',
      position: 24,
    },
    {
      name: 'a value left for a placeholder after a second hidden */, once the first one ended only the nested level of a skipped reversed comment',
      sql: "SELECT 1 /*!!99999 /*! '*/' '*/?' */ */",
      values: ['x'],
      delimiter: '*/',
      position: 24,
    },
    {
      name: 'a value left for a placeholder after */* ends a reversed comment whose hash comment holds /*, which a server that skips the comment nests on',
      sql: 'SELECT 1 /*!!99999 # /*\n */*/* ?',
      values: ['x'],
      delimiter: '/*',
      position: 21,
    },
    {
      name: 'a value left for a placeholder in a string under noBackslashEscapes',
      sql: "SELECT 1 /*!99999 '*/, ? -- ' */",
      values: ['x'],
      sqlMode: noBackslashEscapes,
      delimiter: '*/',
      position: 19,
    },
    {
      name: 'a value left for a placeholder in a double-quoted identifier under ansiQuotes',
      sql: 'SELECT 1 /*!99999 "*/, ? -- " */',
      values: ['x'],
      sqlMode: { ansiQuotes: true },
      delimiter: '*/',
      position: 19,
    },
  ];
  const kept = [
    {
      name: 'a placeholder in a string after a hidden */ when no value is left for it',
      sql: "SELECT ? /*!99999 '*/, ? -- ' */",
      values: ['a'],
      expected: "SELECT 'a' /*!99999 '*/, ? -- ' */",
    },
    {
      name: 'a placeholder in a string inside an optimizer hint when no value is left for it',
      sql: "SELECT ?? FROM t /*+ QB_NAME('*/?') */",
      values: ['id'],
      expected: "SELECT `id` FROM t /*+ QB_NAME('*/?') */",
    },
    {
      name: 'a placeholder after a hidden */ that ends only the nested level, since the skipped comment still holds it',
      sql: "SELECT 1 /*!99999 /*! '*/?' */ */",
      values: ['x'],
      expected: "SELECT 1 /*!99999 /*! '*/?' */ */",
    },
    {
      name: 'three question marks after a hidden */, which format never reads as a placeholder',
      sql: "SELECT 1 /*!99999 '*/???' */",
      values: ['x'],
      expected: "SELECT 1 /*!99999 '*/???' */",
    },
    {
      name: 'a placeholder in a hash comment of a reversed comment, since MySQL runs /*!! without reading its digits as a version',
      sql: 'SELECT 1 /*!!80000 # */ /*M! /*/ ?',
      values: ['x'],
      expected: 'SELECT 1 /*!!80000 # */ /*M! /*/ ?',
    },
    {
      name: 'a placeholder in a string of a reversed comment with four digits, which every server runs',
      sql: "SELECT 1 /*!!1234 '*/?' */",
      values: ['x'],
      expected: "SELECT 1 /*!!1234 '*/?' */",
    },
    {
      name: 'a placeholder in a comment after an executable comment that */* opens where a MariaDB one ends, which every server opens outside any comment',
      sql: 'SELECT /*M! /* c */*/*!05000 */*/* ?',
      values: ['x'],
      expected: 'SELECT /*M! /* c */*/*!05000 */*/* ?',
    },
    {
      name: 'a value left over when no question mark follows the end of the comment',
      sql: "SELECT ? /*!99999 'a' */",
      values: ['x', 'y'],
      expected: "SELECT 'x' /*!99999 'a' */",
    },
  ];
  const rejectedNames = [
    {
      name: 'a string after the */ it holds',
      sql: "SELECT 1 /*!99999 '*/, :id -- ' */",
      position: 19,
    },
    {
      name: 'a hash comment after the */ it holds',
      sql: 'SELECT 1 /*!99999 # */, :id\n */',
      position: 20,
    },
    {
      name: 'a string inside an optimizer hint',
      sql: "SELECT /*+ QB_NAME('*/:id') */ 1",
      position: 20,
    },
  ];

  for (const { name, sql, values, sqlMode, delimiter, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values, { sqlMode }),
        hiddenCommentDelimiterAt(delimiter, position)
      );
    });

  for (const { name, sql, values, expected } of kept)
    it(`should keep ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  for (const { name, sql, position } of rejectedNames)
    it(`should reject in toPositional a name in ${name}, which a server that ends the comment there reads as SQL`, () => {
      assert.throws(
        () => toPositional(sql, { id: 1 }),
        hiddenCommentDelimiterAt('*/', position)
      );
    });
});

describe('Executable comments: past a hidden */, a placeholder counts where each server reads the comments after it', () => {
  const rejected: { name: string; sql: string; sqlMode?: SqlMode }[] = [
    {
      name: 'after a versioned comment that every server skips without reading the quote inside',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ , ?',
    },
    {
      name: 'after a skipped versioned comment that holds a quote and a nested comment',
      sql: `SELECT 0 /*+ -- */ /*!99999 /* ' */ " */ , ?`,
    },
    {
      name: 'after an optimizer hint, which every server ends at its first */',
      sql: 'SELECT 0 /*+ -- */ /*+ " */ , ?',
    },
    {
      name: 'after a plain comment that holds a quote, and a name outside ASCII',
      sql: 'SELECT 0 /*+ -- */ /* " */ , é , /*!99999 " */ , ?',
    },
    {
      name: 'after an executable comment that ends at a */ outside any quote',
      sql: 'SELECT 0 /*+ -- */ /*! 1 */ /*!99999 " */ , ?',
    },
    {
      name: 'after a */ that ends no comment',
      sql: 'SELECT 0 /*+ -- */ */ /*!99999 " */ , ?',
    },
    {
      name: 'after a reversed comment that MySQL runs and MariaDB 13.0 skips',
      sql: 'SELECT 0 /*+ -- */ /*!!50000 " */ , ?',
    },
    {
      name: 'after a versioned comment whose hash comment a server that runs it ends at the line break',
      sql: 'SELECT 0 /*+ x` */ $a$ \' $a$ /*!99999 # */ " x\n , ?',
    },
    {
      name: 'after a versioned comment whose double-dash comment a server that runs it ends at the line break',
      sql: 'SELECT 0 /*+ x` */ $a$ \' $a$ /*!99999 -- */ " x\n , ?',
    },
    {
      name: 'after three question marks, which format never reads as a placeholder',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ , ??? , ?',
    },
    {
      name: 'after an empty comment',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ /**/ , ?',
    },
    {
      name: 'in two question marks right before a letter, the first of which a server reads as a parameter',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ , ??x',
    },
    {
      name: 'after dollar-quoted text, which MySQL 8.1 and later read past a quote inside it',
      sql: "SELECT 0 /*+ -- */ $a$ ' $a$ , ?",
    },
    {
      name: 'after dollar-quoted text that part of its tag right before the closing tag does not end',
      sql: "SELECT 0 /*+ -- */ $ab$ x $a$ab$ ' $ab$ , ?",
    },
    {
      name: 'after a $tag$ right after a digit, which servers may read as the start of dollar-quoted text',
      sql: "SELECT 0 /*+ -- */ 1$a$ ' $a$ , ?",
    },
    {
      name: 'after dollar-quoted text with an empty body',
      sql: 'SELECT 0 /*+ -- */ $ab$$ab$ /*!99999 " */ , ?',
    },
    {
      name: 'after a $tag$ right before a $ that starts no closing tag',
      sql: 'SELECT 0 /*+ -- */ $ab$$xy$ $cd$$x$ /*!99999 " */ , ?',
    },
    {
      name: 'after a $tag$ that no closing tag follows, which servers before MySQL 8.1 read as a name',
      sql: 'SELECT 0 /*+ -- */ $ab$ x $a$ /*!99999 " */ , ?',
    },
    {
      name: 'after a reversed comment that MariaDB 13.0 skips, past a $ that MariaDB reads as part of a name',
      sql: 'SELECT 0 /*+ -- */ $a$ /*!!50000 " */ , ?',
    },
    {
      name: 'after a versioned comment that every server skips, under noBackslashEscapes',
      sql: "SELECT 0 /*+ -- */ /*!99999 ' */ , ?",
      sqlMode: noBackslashEscapes,
    },
    {
      name: 'after a reversed comment that MySQL runs and MariaDB 13.0 skips, under noBackslashEscapes',
      sql: "SELECT 0 /*+ -- */ /*!!50000 ' */ , ?",
      sqlMode: noBackslashEscapes,
    },
  ];
  const rejectedInToPositional = [
    {
      name: 'the placeholder after the comments, which MySQL binds to the second value',
      sql: "UPDATE t SET a = ? /*M! , b = ? */ /*+ -- */ /*!99999 ' */ , c = ? WHERE id = 1",
      values: ['first', 'second'],
      position: 42,
    },
    {
      name: 'the placeholder after the comments, when the only one before them is in the hint',
      sql: 'SELECT 0 /*+ ? -- */ /*!99999 " */ , ?',
      values: ['first'],
      position: 18,
    },
    {
      name: 'a name after the comments, past an assignment operator',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ , @a := :id',
      values: { id: 1 },
      position: 16,
    },
  ];

  for (const { name, sql, sqlMode } of rejected)
    it(`should reject a value left for a placeholder ${name}`, () => {
      assert.throws(
        () => format(sql, ['x'], { sqlMode }),
        hiddenCommentDelimiterAt('*/', 16)
      );
    });

  for (const { name, sql, values, position } of rejectedInToPositional)
    it(`should reject in toPositional ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        hiddenCommentDelimiterAt('*/', position)
      );
    });
});

describe('Executable comments: past a hidden */, toPositional rejects a placeholder that a server reads after a later */*', () => {
  const rejected: {
    name: string;
    sql: string;
    values: SqlValue[] | Record<string, SqlValue>;
    sqlMode?: SqlMode;
    position: number;
  }[] = [
    {
      name: 'after an optimizer hint that a string ends, inside a versioned comment that every server skips',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'when no placeholder comes before the comment',
      sql: "SELECT 0 /*!99999 /*+ '*/' */* 2 , ?",
      values: ['a'],
      position: 23,
    },
    {
      name: 'after an optimizer hint that a quoted name ends',
      sql: 'SELECT ? , 0 /*!99999 ? /*+ `*/` */* 2 , ?',
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'inside a versioned comment that only MariaDB skips',
      sql: "SELECT ? , 0 /*!50700 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'under noBackslashEscapes',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      sqlMode: noBackslashEscapes,
      position: 29,
    },
    {
      name: 'given as a name',
      sql: "SELECT :a , 0 /*!99999 :b /*+ '*/' */* 2 , :c",
      values: { a: 1, b: 2, c: 3 },
      position: 31,
    },
    {
      name: 'after thousands of optimizer hints that a string ends, each inside a versioned comment that every server skips',
      sql: `SELECT ? , ${hintsEndedInStrings}?`,
      values: ['a', 'b'],
      position: 29,
    },
    {
      name: 'after thousands of optimizer hints that a string ends, under noBackslashEscapes',
      sql: `SELECT ? , ${hintsEndedInStrings}?`,
      values: ['a', 'b'],
      sqlMode: noBackslashEscapes,
      position: 29,
    },
  ];
  const converted: { name: string; sql: string; sqlMode?: SqlMode }[] = [
    {
      name: 'when none follows it',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2",
    },
    {
      name: 'when only a line comment holds a question mark after it, under noBackslashEscapes',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 -- ?\n",
      sqlMode: noBackslashEscapes,
    },
  ];

  for (const { name, sql, values, sqlMode, position } of rejected)
    it(`should reject a placeholder ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, { sqlMode }),
        hiddenCommentDelimiterAt('*/', position)
      );
    });

  for (const { name, sql, sqlMode } of converted)
    it(`should convert the placeholders before the */* ${name}`, () => {
      const actual = toPositional(sql, [1, 2], { sqlMode });

      assert.deepStrictEqual(actual, { sql, values: [1, 2] });
    });

  it('should convert the placeholder before thousands of /*/, each after a reversed MariaDB comment whose dollar-quoted text holds */ and a versioned comment whose */ follows a quote after a backslash, under noBackslashEscapes', () => {
    const reversedCommentsEndedInText =
      '/*M!!100100 $a$ */ $a$ /*!99999 "\\"*/" /*/ '.repeat(40_000);
    const sql = `SELECT ? , ${reversedCommentsEndedInText} , ?`;
    const actual = toPositional(sql, ['a', 'b'], {
      sqlMode: noBackslashEscapes,
    });

    assert.deepStrictEqual(actual, { sql, values: ['a'] });
  });
});

describe('Executable comments: past a hidden */, format rejects a value left over for a placeholder that a server reads after a later */*', () => {
  const rejected: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    position: number;
  }[] = [
    {
      name: 'after an optimizer hint that a string ends, inside a versioned comment that every server skips',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'when no placeholder comes before the comment',
      sql: "SELECT 0 /*!99999 /*+ '*/' */* 2 , ?",
      values: ['a'],
      position: 23,
    },
    {
      name: 'after an optimizer hint that a quoted name ends',
      sql: 'SELECT ? , 0 /*!99999 ? /*+ `*/` */* 2 , ?',
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'inside a versioned comment that only MariaDB skips',
      sql: "SELECT ? , 0 /*!50700 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'inside a versioned comment that only a MariaDB node in a Galera cluster runs, after a string that holds an escaped quote',
      sql: "SELECT ? , 0 /*!99997 ? /*+ '\\'*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      position: 31,
    },
    {
      name: 'inside dollar-quoted text, which MySQL before 8.1 and MariaDB read as SQL',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 , $$ ? $$",
      values: ['a', 'b', 'c'],
      position: 29,
    },
    {
      name: 'under noBackslashEscapes',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b', 'c'],
      sqlMode: noBackslashEscapes,
      position: 29,
    },
    {
      name: 'that a server under noBackslashEscapes reads after a quote that follows three backslashes',
      sql: "SELECT ? , 0 /*!40000 /*+ , ? , `? */` */* 2 , 'x\\\\\\'' , ? , '?'",
      values: ['a', 'b', 'c'],
      sqlMode: noBackslashEscapes,
      position: 35,
    },
    {
      name: 'after thousands of optimizer hints that a string ends, each inside a versioned comment that every server skips',
      sql: `SELECT ? , ${hintsEndedInStrings}?`,
      values: ['a', 'b'],
      position: 29,
    },
    {
      name: 'after thousands of optimizer hints that a string ends, under noBackslashEscapes',
      sql: `SELECT ? , ${hintsEndedInStrings}?`,
      values: ['a', 'b'],
      sqlMode: noBackslashEscapes,
      position: 29,
    },
  ];
  const written: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'with a value left over when no placeholder follows the */*',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2",
      values: ['a', 'b', 'c'],
      expected: "SELECT 'a' , 0 /*!99999 'b' /*+ '*/' */* 2",
    },
    {
      name: 'without a value left over, leaving the placeholder past the */* as written',
      sql: "SELECT ? , 0 /*!99999 ? /*+ '*/' */* 2 , ?",
      values: ['a', 'b'],
      expected: "SELECT 'a' , 0 /*!99999 'b' /*+ '*/' */* 2 , ?",
    },
  ];

  for (const { name, sql, values, sqlMode, position } of rejected)
    it(`should reject a placeholder ${name}`, () => {
      assert.throws(
        () => format(sql, values, { sqlMode }),
        hiddenCommentDelimiterAt('*/', position)
      );
    });

  for (const { name, sql, values, expected } of written)
    it(`should write the values ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Executable comments: under noBackslashEscapes, past a hidden */, format rejects a quote after an odd number of backslashes past a later */* when a placeholder follows it in either mode', () => {
  const rejected: {
    name: string;
    sql: string;
    values: SqlValue[];
    position: number;
  }[] = [
    {
      name: 'after an optimizer hint that a string ends, inside a versioned comment that every server skips',
      sql: "SELECT 0 , ? /*!99999 /*+ ? \"! */\" */* 2 , 'a\\'' , ? -- ' '",
      values: ['a', 'b'],
      position: 46,
    },
    {
      name: 'after an optimizer hint that a quoted name ends, with a value left over',
      sql: "SELECT 0 /*!80000 /*+ `? */` 1 */* 2 , 'a\\'' , ? -- '",
      values: ['a'],
      position: 42,
    },
  ];

  for (const { name, sql, values, position } of rejected)
    it(`should reject the quote ${name}`, () => {
      assert.throws(
        () => format(sql, values, { sqlMode: noBackslashEscapes }),
        ambiguousQuoteAt(position)
      );
    });

  it('should keep rejecting first a value left over for a placeholder that a server reads past the hidden */', () => {
    assert.throws(
      () =>
        format(
          'SELECT 0 , /*!50000 /*+ ? "? */" */* , \'\\\' , ?',
          ['a', 'b', 'c'],
          {
            sqlMode: noBackslashEscapes,
          }
        ),
      hiddenCommentDelimiterAt('*/', 29)
    );
  });

  it('should write the values when no placeholder follows the quote in either mode', () => {
    const actual = format(
      "SELECT 0 , ? /*!99999 /*+ ? \"! */\" */* 2 , 'a\\'' , 1 -- ' '",
      ['a', 'b'],
      { sqlMode: noBackslashEscapes }
    );

    assert.strictEqual(
      actual,
      "SELECT 0 , 'a' /*!99999 /*+ 'b' \"! */\" */* 2 , 'a\\'' , 1 -- ' '"
    );
  });
});

describe('Executable comments: under noBackslashEscapes, format checks the quote past a hidden */ whatever an earlier call or the code of a value formatted', () => {
  const sql = 'SELECT ? , $a$ ? $a$ , /*!50000 /*+ ? "? */" */* , \'\\\' , ?';
  const options = { sqlMode: noBackslashEscapes };
  const formatWithValuesLeftOver = (): void => {
    assert.throws(
      () => format(sql, [1, 2, 3, 4], options),
      placeholderInDollarQuotedTextAt(15, 11)
    );
  };
  const valueCode: { name: string; values: () => SqlValue[] }[] = [
    {
      name: 'the toString of a value',
      values: () => [
        {
          toString: () => {
            formatWithValuesLeftOver();

            return '1';
          },
        },
      ],
    },
    {
      name: 'a getter of the values array',
      values: () =>
        Object.defineProperty([], 0, {
          get: () => {
            formatWithValuesLeftOver();

            return 1;
          },
        }),
    },
    {
      name: 'a proxy of the values array that reads a value',
      values: () =>
        new Proxy([1], {
          get: (target, key) => {
            if (key === '0') formatWithValuesLeftOver();

            return Reflect.get(target, key);
          },
        }),
    },
    {
      name: 'a proxy of the values array that reads its length',
      values: () =>
        new Proxy([1], {
          get: (target, key) => {
            if (key === 'length') formatWithValuesLeftOver();

            return Reflect.get(target, key);
          },
        }),
    },
    {
      name: 'the getTime of a date of its own',
      values: () => [
        Object.defineProperty(new Date(0), 'getTime', {
          value: () => {
            formatWithValuesLeftOver();

            return 0;
          },
        }),
      ],
    },
  ];

  it('should reject the quote after a call with values left over was rejected for the dollar-quoted text', () => {
    assert.throws(
      () => format(sql, [1, 2, 3, 4], options),
      placeholderInDollarQuotedTextAt(15, 11)
    );
    assert.throws(() => format(sql, [1], options), ambiguousQuoteAt(53));
  });

  for (const { name, values } of valueCode)
    it(`should reject the quote when ${name} makes such a call`, () => {
      assert.throws(() => format(sql, values(), options), ambiguousQuoteAt(53));
    });
});

describe('Executable comments: past a hidden */, the servers read quotes, line comments, and parameters as they do', () => {
  const rejected = [
    {
      name: 'that MySQL before 8.1 reads past a $tag$ it reads as a name, after an optimizer hint',
      sql: "SELECT /*M! --  */ /*+ ' */ $a$ ? $a$",
      position: 16,
    },
    {
      name: 'after the second */, which ends a comment nested in a skipped versioned one',
      sql: 'SELECT 0 /*!99999 /*!99999 ` */ " */ $a$ \' $a$ , ?',
      position: 29,
    },
  ];
  const accepted = [
    {
      name: 'in a string',
      sql: "SELECT 0 /*+ -- */ /*!99999 \" */ , '?'",
    },
    {
      name: 'in a hash comment',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ # ?\n',
    },
    {
      name: 'in a double-dash comment',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ -- ?\n',
    },
    {
      name: 'in a hash comment that no line break ends',
      sql: 'SELECT 0 /*+ x` */ $a$ \' $a$ /*!99999 # */ " x , ?',
    },
    {
      name: 'among three question marks, which format never reads as a placeholder',
      sql: 'SELECT 0 /*+ -- */ /*!99999 " */ , ???',
    },
    {
      name: 'in a string that MariaDB reads past a $tag$ it reads as a name, in a comment that only MariaDB runs',
      sql: "SELECT 0 /*+ -- */ /*+ ` */ /*M! $a$ ' $a$ , ? */",
    },
    ...['a', '1', '_', '$', 'é'].map((character) => ({
      name: `right before ${character}, which a server reads as no parameter`,
      sql: `SELECT 0 /*+ -- */ /*!99999 " */ , ?${character}`,
    })),
  ];

  for (const { name, sql, position } of rejected)
    it(`should reject a value left for a placeholder ${name}`, () => {
      assert.throws(
        () => format(sql, ['x']),
        hiddenCommentDelimiterAt('*/', position)
      );
    });

  for (const { name, sql } of accepted)
    it(`should leave a value over for a ? ${name}`, () => {
      const actual = format(sql, ['x']);

      assert.strictEqual(actual, sql);
    });

  it('should reject in toPositional three question marks, each a parameter to every server', () => {
    assert.throws(
      () => toPositional('SELECT 0 /*+ -- */ /*!99999 " */ , ???', []),
      hiddenCommentDelimiterAt('*/', 16)
    );
  });

  it('should convert in toPositional a query whose only ? past the end comes right before a letter, which a server reads as no parameter', () => {
    const sql = 'SELECT 0 /*+ -- */ /*!99999 " */ , ?x';
    const actual = toPositional(sql, []);

    assert.deepStrictEqual(actual, { sql, values: [] });
  });

  it('should reject a value left over for the placeholder that MySQL reads past the dollar-quoted text in the error of the text, ahead of the error of the hidden */', () => {
    assert.throws(
      () => format('SELECT $a$ ? $a$ /*+ -- */ /*!99999 " */ , ?', [1, 2]),
      placeholderInDollarQuotedTextAt(11, 7)
    );
  });

  it('should reject under noBackslashEscapes a placeholder that format reads past a hidden */ and a quote after a backslash in the error of the comment, before the one in dollar-quoted text', () => {
    assert.throws(
      () =>
        format("SELECT $a$ ? $a$ /*!50700 # */ $ '\\' , ?", [1, 2], {
          sqlMode: noBackslashEscapes,
        }),
      hiddenCommentDelimiterAt('*/', 28)
    );
  });
});

describe('Executable comments: toPositional rejects a placeholder that MariaDB reads past a hidden */, whatever MySQL reads past dollar-quoted text', () => {
  const rejected = [
    {
      name: 'a placeholder in a MariaDB comment, before a placeholder past dollar-quoted text',
      sql: "SELECT 0 /*+ $a$ ? */ /*M!999999 ? */, $a$ ' $a$ , ?",
      values: ['x'],
      position: 19,
    },
    {
      name: 'an identifier placeholder in a MariaDB comment, before a name past dollar-quoted text',
      sql: "SELECT 0 /*+ $a$ */ /*M!999999 :id */, $a$ ' $a$ , :id",
      values: { id: 1 },
      position: 17,
    },
    {
      name: 'a name in a MariaDB comment inside an executable comment',
      sql: "SELECT 0 /*!50000 $a$ */ /*M!100100 :id */, $a$ ' $a$ , ?",
      values: { id: 1 },
      position: 22,
    },
    {
      name: 'three question marks in a MariaDB comment that MySQL skips as plain',
      sql: "SELECT 0 /*M!999999 $a$ */ /*M! ??? */, $a$ ' $a$ , ???",
      values: [],
      position: 24,
    },
  ];

  for (const { name, sql, values, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        dollarQuotedCommentDelimiterAt('*/', position)
      );
    });
});

describe('Executable comments: toPositional rejects the placeholders that servers read differently, as format does', () => {
  const rejected: {
    name: string;
    sql: string;
    sqlMode?: SqlMode;
    error: { name: string; message: string };
  }[] = [
    {
      name: 'a name after the comment, when a string in it holds */',
      sql: "SELECT /*!40101 '*/:a' */ :b",
      error: hiddenCommentDelimiterAt('*/', 17),
    },
    {
      name: 'a name after a quote in an optimizer hint, which every server ends at its first */',
      sql: "SELECT 0 /*+ ' */ , :id",
      error: hiddenCommentDelimiterAt('*/', 15),
    },
    {
      name: 'a name after a backtick in an optimizer hint',
      sql: 'SELECT /*+ `x */ 0, :id',
      error: hiddenCommentDelimiterAt('*/', 14),
    },
    {
      name: 'a name after -- in an optimizer hint',
      sql: 'SELECT /*+ -- */ 0, :id',
      error: hiddenCommentDelimiterAt('*/', 14),
    },
    {
      name: 'a name after a double quote in an optimizer hint under ansiQuotes',
      sql: 'SELECT /*+ " */ 0, :id',
      sqlMode: { ansiQuotes: true },
      error: hiddenCommentDelimiterAt('*/', 13),
    },
    {
      name: 'a name after a string that holds */* in a MariaDB comment, which MySQL ends there',
      sql: "SELECT 0 /*M! '*/* :a /* *' */, :b",
      error: hiddenCommentDelimiterAt('*/', 15),
    },
    {
      name: 'a name after a quote in a reversed comment',
      sql: "SELECT 0 /*!!50000 ' */ , :id",
      error: hiddenCommentDelimiterAt('*/', 21),
    },
    {
      name: 'a name after a */ that servers read as the end of different comments',
      sql: 'SELECT /*!99999 /*! c */ :a */, :b',
      error: divergentCommentEndAt(22),
    },
    {
      name: 'a name after a */* that ends a comment for a server that runs it, but only the nested one for a server that skips it',
      sql: 'SELECT 0 /*!99999 /*! 1 */* :a */ , :b',
      error: divergentCommentEndAt(24),
    },
    {
      name: 'a name after a hidden */, when a */* that toPositional reads past comes before it',
      sql: "SELECT /*+ BKA(t) */* FROM t /*!99999 '*/' */ WHERE id = :id",
      error: hiddenCommentDelimiterAt('*/', 39),
    },
    {
      name: 'three question marks after a hidden */, each one a placeholder to toPositional',
      sql: "SELECT 1 /*!99999 '*/???' */",
      error: hiddenCommentDelimiterAt('*/', 19),
    },
    {
      name: 'a name after a hidden */ in a string that ends in a backslash under noBackslashEscapes',
      sql: "SELECT 1 /*!99999 '*/, :a -- \\' */",
      sqlMode: noBackslashEscapes,
      error: hiddenCommentDelimiterAt('*/', 19),
    },
    {
      name: 'a name after a hidden */ in a comment that comes after the first name',
      sql: "SELECT :a /*!99999 '*/' */ , :b",
      error: hiddenCommentDelimiterAt('*/', 20),
    },
    {
      name: 'a name after a string that holds /* in a comment that a server skips, which nests a comment there',
      sql: "SELECT /*!99999 '/*' */ , :b */ , :a",
      error: hiddenCommentDelimiterAt('/*', 17),
    },
    {
      name: 'a name after a hidden */ in the second of two comments',
      sql: "SELECT /*!50000 1 */ , /*!99999 '*/' */ :b",
      error: hiddenCommentDelimiterAt('*/', 33),
    },
    {
      name: 'a name after a hidden */, when a $ inside a name comes before the comment',
      sql: "SELECT a$b, /*!99999 '*/' */ :x",
      error: hiddenCommentDelimiterAt('*/', 22),
    },
    {
      name: 'a name in dollar-quoted text after a hidden */, which servers before MySQL 8.1 read as SQL',
      sql: "SELECT 1 /*!99999 '*/ $$ :a $$' */",
      error: hiddenCommentDelimiterAt('*/', 19),
    },
    {
      name: 'a name that every server reads after the */ that ends an optimizer hint inside dollar-quoted text that never closes',
      sql: 'SELECT /*+ $$ */ 1 , :a',
      error: dollarQuotedCommentDelimiterAt('*/', 14),
    },
    {
      name: 'a name that a server reads after the */ that ends a skipped comment inside dollar-quoted text that never closes',
      sql: 'SELECT 1 /*!99999 $$ */ , :a',
      error: dollarQuotedCommentDelimiterAt('*/', 21),
    },
    {
      name: 'a name that a server reads after the */ that ends a skipped comment inside dollar-quoted text that closes past it',
      sql: 'SELECT 1 /*!99999 $$ */ , :a $$',
      error: dollarQuotedCommentDelimiterAt('*/', 21),
    },
    {
      name: 'a name in dollar-quoted text after a quote, which a server that skips the comment reads as SQL past the */ in the text',
      sql: "SELECT /*!99999 $$ '*/ :a $$ */",
      error: dollarQuotedCommentDelimiterAt('*/', 20),
    },
    {
      name: 'a name in dollar-quoted text that a server that skips the comment reads as SQL past the */ in the text, after a name before that */',
      sql: 'SELECT /*!99999 $$ :b */ :a $$ */',
      error: dollarQuotedCommentDelimiterAt('*/', 22),
    },
    {
      name: 'a name that a server reads after the */ inside dollar-quoted text that starts right where other text closes',
      sql: 'SELECT /*!99999 $a$ x $a$$b$ */ , :a',
      error: dollarQuotedCommentDelimiterAt('*/', 29),
    },
    {
      name: 'a name that a server reads once the */ after a comment nested in dollar-quoted text ends a skipped versioned comment',
      sql: 'SELECT /*!99999 $$ /* */ */ , :a',
      error: dollarQuotedCommentDelimiterAt('/*', 19),
    },
    {
      name: 'question marks that only format reads after */*, where every server reads a comment',
      sql: 'SELECT /*!!50000 */* 0 /*/ , ? /*M! , :a , ? */',
      error: overlappingCommentEndAt(17),
    },
    {
      name: 'a name that only format reads after */*, where every server reads a string',
      sql: 'SELECT /*!100000 */* 0 , " /*/ :b \n/*/"',
      error: overlappingCommentEndAt(17),
    },
    {
      name: 'a name between the /*/ that ends a MariaDB comment for MySQL and the */* that ends it for MariaDB',
      sql: 'SELECT /*M! /*/ /*/ :a */*',
      error: overlappingCommentStartAt(12),
    },
    {
      name: 'a name that MySQL reads after the */ that ends a MariaDB comment inside dollar-quoted text, since MySQL skips the comment',
      sql: 'SELECT 0 /*M! $$ */ , :b',
      error: dollarQuotedCommentDelimiterAt('*/', 17),
    },
    {
      name: 'a name that a server reads after the */ that ends a reversed comment inside dollar-quoted text, since MariaDB 13.0 skips the comment',
      sql: 'SELECT 0 /*!!99999 $$ */ , :a',
      error: dollarQuotedCommentDelimiterAt('*/', 22),
    },
    {
      name: 'a name that a server reads after the */ that ends a skipped comment inside dollar-quoted text, after a string that holds */',
      sql: "SELECT /*! */* '*/' /*!99999 $$ */ , :a",
      error: dollarQuotedCommentDelimiterAt('*/', 32),
    },
    {
      name: 'a question mark in a string after dollar-quoted text that holds a backtick, at the */ that format reads in the string',
      sql: 'SELECT /*!99999 $$ ` $$ `$$ "*/ , ?',
      error: hiddenCommentDelimiterAt('*/', 29),
    },
    {
      name: 'a name after the */ right after dollar-quoted text that holds a backtick, at the */ that format reads in an identifier',
      sql: 'SELECT /*+ $$ ` $$*/* 0 , :a',
      error: hiddenCommentDelimiterAt('*/', 18),
    },
    {
      name: 'a name after a plain comment nested in a MariaDB comment, whose */ ends the MariaDB comment for MySQL',
      sql: 'SELECT /*M!100100 /* c */ :a */',
      error: divergentCommentEndAt(23),
    },
    {
      name: 'a name after an executable comment nested in a skipped versioned comment, whose */ ends both for a server that runs them',
      sql: 'SELECT /*!99999 /*! c */ */ , :b',
      error: divergentCommentEndAt(22),
    },
    {
      name: 'a name after a */ in a string of an executable comment that follows a string holding /*! and /*',
      sql: "SELECT '/*! /*' /*!50000 \" */ */ , :a",
      error: hiddenCommentDelimiterAt('*/', 27),
    },
    {
      name: 'a name after a */ hidden in a quoted name, at the */ rather than at an earlier */* past which servers read differently',
      sql: 'SELECT 0 /*M!/* a */ */* , 1 AS `*/` , :a',
      error: hiddenCommentDelimiterAt('*/', 33),
    },
    {
      name: 'a name after a */ hidden in a line comment, at the */ rather than at an earlier /*/ past which servers read differently',
      sql: 'SELECT 0 /*M!999999 , 1 /*/ , 2 */ , 1 -- */\n , :a */*2',
      error: hiddenCommentDelimiterAt('*/', 42),
    },
    {
      name: 'a name that a server reads past a */ hidden in a string, at the */ rather than at an earlier /*/ past which servers read differently',
      sql: 'SELECT 0 /*M!100100/*!!/*/ */ * , :a /*+ , "\\" */ , :b */*',
      error: hiddenCommentDelimiterAt('*/', 47),
    },
    {
      name: 'a name after a /*/ past which servers read differently, at the /*/ rather than at a later quote after a backslash',
      sql: 'SELECT 0 /*M!999999 , :a , "\\" , \'#\' /*/ , :b',
      sqlMode: noBackslashEscapes,
      error: overlappingCommentStartAt(37),
    },
    {
      name: 'a name after a */* that ends an optimizer hint, at the */* rather than at a later quote after a backslash',
      sql: "SELECT 0 /*+ , :a */*2 /*+ , 'x\\' ' , :b */ , :id",
      sqlMode: noBackslashEscapes,
      error: overlappingCommentEndAt(18),
    },
  ];
  const converted: {
    name: string;
    sql: string;
    expected: PositionalQuery;
  }[] = [
    {
      name: 'a name before a comment whose hidden */ leaves no placeholder after it',
      sql: "SELECT :a /*!99999 '*/' */",
      expected: { sql: "SELECT ? /*!99999 '*/' */", values: [1] },
    },
    {
      name: 'a name before a $ after a dot, which servers read differently, when no placeholder follows the hidden */ of the comment past it',
      sql: "SELECT :a , 1.$a$ /*!99999 '*/' */",
      expected: { sql: "SELECT ? , 1.$a$ /*!99999 '*/' */", values: [1] },
    },
    {
      name: 'no name after a hidden */ that ends only the nested level, since the skipped comment still holds it',
      sql: "SELECT 1 /*!99999 /*! '*/:a' */ */",
      expected: { sql: "SELECT 1 /*!99999 /*! '*/:a' */ */", values: [] },
    },
    {
      name: 'a name after a */ that ends different comments, when every server reads on as SQL',
      sql: 'SELECT 1 /*M! /*+ a */ , :b',
      expected: { sql: 'SELECT 1 /*M! /*+ a */ , ?', values: [2] },
    },
    {
      name: 'a name that ends right where servers read the */ after it as the end of different comments',
      sql: 'SELECT /*!99999 /*! :a*/ 1 */',
      expected: { sql: 'SELECT /*!99999 /*! ?*/ 1 */', values: [1] },
    },
    {
      name: 'names after two comments that every server ends at their first */',
      sql: 'SELECT /*+ BKA(t) */ * FROM t /*!50000 FORCE INDEX (i) */ WHERE id = :a AND name = :b',
      expected: {
        sql: 'SELECT /*+ BKA(t) */ * FROM t /*!50000 FORCE INDEX (i) */ WHERE id = ? AND name = ?',
        values: [1, 2],
      },
    },
    {
      name: 'a name inside a MariaDB comment before the /*/ that ends it, which format reads there too',
      sql: 'SELECT /*M!999999 , :a /*/*/ 0',
      expected: { sql: 'SELECT /*M!999999 , ? /*/*/ 0', values: [1] },
    },
    {
      name: 'a name after dollar-quoted text that closes before the end of a comment that a server skips',
      sql: 'SELECT /*!99999 $$ a $$ */ , :a',
      expected: { sql: 'SELECT /*!99999 $$ a $$ */ , ?', values: [1] },
    },
    {
      name: 'a name after dollar-quoted text in a comment that a server skips, when the text holds a $$ that starts no text of its own',
      sql: "SELECT /*!99999 $a$ $$ $a$ */ , :b /*! '/*' */",
      expected: {
        sql: "SELECT /*!99999 $a$ $$ $a$ */ , ? /*! '/*' */",
        values: [2],
      },
    },
    {
      name: 'only the name before a skipped comment whose dollar-quoted text holds its */, when format reads the name past that */ in a string',
      sql: "SELECT :b /*!99999 $a$ */, $a$ ' $a$ , :a",
      expected: {
        sql: "SELECT ? /*!99999 $a$ */, $a$ ' $a$ , :a",
        values: [2],
      },
    },
    {
      name: 'no name after dollar-quoted text that holds the */ of a comment every server runs, as in any dollar-quoted text',
      sql: 'SELECT 1 /*! $$ */ , :a',
      expected: { sql: 'SELECT 1 /*! $$ */ , :a', values: [] },
    },
    {
      name: 'a name right before the /*/ that ends a MariaDB comment for MySQL, which format reads there too',
      sql: 'SELECT /*M! :b/*/* 0',
      expected: { sql: 'SELECT /*M! ?/*/* 0', values: [2] },
    },
    {
      name: 'a name before an executable comment that never ends',
      sql: 'SELECT :a /*!50000 2',
      expected: { sql: 'SELECT ? /*!50000 2', values: [1] },
    },
    {
      name: 'a name after a stray */, before a comment that holds dollar-quoted text that servers read differently',
      sql: "SELECT 1 */ , :a /*!50000 $$ it's $$ */",
      expected: { sql: "SELECT 1 */ , ? /*!50000 $$ it's $$ */", values: [1] },
    },
    {
      name: 'names after a plain comment nested in a versioned comment, which every server ends at the same */',
      sql: 'SELECT * FROM t /*!50000 FORCE INDEX (i) /* note */ */ WHERE id = :a AND name = :b',
      expected: {
        sql: 'SELECT * FROM t /*!50000 FORCE INDEX (i) /* note */ */ WHERE id = ? AND name = ?',
        values: [1, 2],
      },
    },
  ];

  for (const { name, sql, sqlMode, error } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, { a: 1, b: 2, id: 7 }, { sqlMode }),
        error
      );
    });

  for (const { name, sql, expected } of converted)
    it(`should convert ${name}`, () => {
      const actual = toPositional(sql, { a: 1, b: 2 });

      assert.deepStrictEqual(actual, expected);
    });
});

describe('Executable comments: a string that ends in a backslash under noBackslashEscapes hides no placeholder that a server reads', () => {
  const rejected = [
    {
      name: 'a value left for a placeholder that */* exposes after the string',
      sql: "SELECT ? /*!1 1 */* 'C:\\' ? */ /*!1 2 */",
      values: [1, 2],
      position: 16,
    },
    {
      name: 'a value left for a placeholder that a */* after the string exposes',
      sql: "SELECT ? /*!1 1 */* 'C:\\' */ /*!1 1 */* ? */",
      values: [1, 2],
      position: 16,
    },
    {
      name: 'a value left for a placeholder that a hidden */ after the string exposes',
      sql: "SELECT ? /*!1 1 */* 'C:\\' */ /*!99999 '*/ ?' */",
      values: [1, 2],
      position: 16,
    },
    {
      name: 'a value left for a placeholder in a MariaDB comment that the string may keep open',
      sql: "SELECT ? /*!1 1 */* /*M! ? 'C:\\' */* 1",
      values: [1, 2],
      position: 16,
    },
  ];
  const rejectedAsAmbiguous = [
    {
      name: 'a placeholder that a server reading backslash escapes reads after the string, past the /*/ that ends an optimizer hint',
      sql: "SELECT 0 /*+ a /*/ , 'x\\' ' , ?",
      values: [1],
      position: 24,
    },
    {
      name: 'a placeholder after the string past a /*/, when every value is written before it',
      sql: "SELECT ? , 0 /*+ a /*/ , 'x\\' ' , ?",
      values: [1],
      position: 28,
    },
    {
      name: 'a placeholder that a server reading backslash escapes reads after the string, past the */* that ends an executable comment',
      sql: "SELECT 2 /*! * 3 */* 4 , 'x\\' ' , ?",
      values: [1],
      position: 28,
    },
    {
      name: 'placeholders after a double-quoted string past the /*/ at which MySQL ends a MariaDB comment',
      sql: 'SELECT 0/*!  /*M!999999 /*/ , "/*\\" ", ?, ?/*!50700 */',
      values: [1, 2, 3],
      position: 34,
    },
    {
      name: 'a placeholder past a /*/, when dollar-quoted text that servers read differently comes before it',
      sql: "SELECT ? , $$ 'a' $$ , ? , 0 /*+ a /*/ , 'x\\' ' , ?",
      values: [1],
      position: 44,
    },
  ];
  const rejectedBeforeValueLeftOver = [
    {
      name: 'a /*/ right before * before a value left over for a placeholder that a server reads past it',
      sql: "SELECT 0 /*+ /*/* ? , 'a\\'' , ?",
      values: [1],
      position: 25,
    },
    {
      name: 'a */* before a value left over for a placeholder inside a /*M! comment that MySQL reads as a plain comment',
      sql: "SELECT ? /*M! ? */* /*M!!100100 \"? */\" */*/ 'a\\'' ?",
      values: [1, 2],
      position: 47,
    },
  ];
  const rejectedInToPositional = [
    {
      name: 'a name that */* exposes after the string',
      sql: "SELECT :a /*!1 1 */* 'C:\\' :b */ /*!1 2 */",
      position: 25,
    },
    {
      name: 'a name that a */* after the string exposes',
      sql: "SELECT :a /*!1 1 */* 'C:\\' */ /*!1 1 */* :b */",
      position: 25,
    },
    {
      name: 'a name that a */* after the string exposes when no name comes before the comment',
      sql: "SELECT 1 /*!1 1 */* 'C:\\' */ /*!1 1 */* :b */",
      position: 24,
    },
    {
      name: 'names past the */* at which every server ends the comment, which a server reading backslash escapes reads inside the string',
      sql: "SELECT /*! 1 */* 'a\\' , :a -- '\n, :b",
      position: 20,
    },
    {
      name: 'a name past the */* at which every server ends the comment after the string',
      sql: 'SELECT "!\\" /*! , "a -- " */* , :b',
      position: 10,
    },
    {
      name: 'a name that only a server reading backslash escapes reads after the string, past the /*/ that ends an optimizer hint',
      sql: "SELECT 0 /*+ a /*/ , 'x\\' ' , :b",
      position: 24,
    },
  ];

  for (const { name, sql, values, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values, { sqlMode: noBackslashEscapes }),
        overlappingCommentEndAt(position)
      );
    });

  for (const { name, sql, values, position } of rejectedAsAmbiguous)
    it(`should reject the quote before ${name}`, () => {
      assert.throws(
        () => format(sql, values, { sqlMode: noBackslashEscapes }),
        ambiguousQuoteAt(position)
      );
    });

  for (const { name, sql, values, position } of rejectedBeforeValueLeftOver)
    it(`should reject the quote past ${name}`, () => {
      assert.throws(
        () => format(sql, values, { sqlMode: noBackslashEscapes }),
        ambiguousQuoteAt(position)
      );
    });

  it('should reject a value after dollar-quoted text that servers read differently before the quote past a /*/', () => {
    assert.throws(
      () =>
        format("SELECT ? , $$ 'a' $$ , ? , 0 /*+ a /*/ , 'x\\' ' , ?", [1, 2], {
          sqlMode: noBackslashEscapes,
        }),
      placeholderAfterDollarQuotedTextAt(23, 11)
    );
  });

  for (const { name, sql, position } of rejectedInToPositional)
    it(`should reject in toPositional the quote before ${name}`, () => {
      assert.throws(
        () =>
          toPositional(sql, { a: 1, b: 2 }, { sqlMode: noBackslashEscapes }),
        ambiguousQuoteAt(position)
      );
    });

  it('should reject in toPositional a quote after a backslash that a name follows past the */* at which a server reading backslash escapes ends the comment', () => {
    assert.throws(
      () =>
        toPositional(
          'SELECT /*! "a\\" , "*/* /*! :id */',
          { id: 1 },
          { sqlMode: noBackslashEscapes }
        ),
      ambiguousQuoteAt(14)
    );
  });

  it('should reject in toPositional a quote after a backslash in a MariaDB comment that ends right before *, at the quote rather than at the comment', () => {
    assert.throws(
      () =>
        toPositional(
          'SELECT 1 /*M! /*M!100100 "x\\" */* :a /*+ a */*',
          { a: 1 },
          { sqlMode: noBackslashEscapes }
        ),
      ambiguousQuoteAt(28)
    );
  });

  it('should reject in toPositional a quote after a backslash that a name follows, rather than a hidden */ that an earlier name follows', () => {
    assert.throws(
      () =>
        toPositional(
          "SELECT /*!99999 '*/' */ :a , 'b\\' , :x",
          { a: 1, x: 2 },
          { sqlMode: noBackslashEscapes }
        ),
      ambiguousQuoteAt(32)
    );
  });

  it('should write a value under noBackslashEscapes when the quote after a backslash sits in a comment that no server ends early', () => {
    const actual = format("SELECT /*! 1 */ /* \\' */ , ?", [1], {
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(actual, "SELECT /*! 1 */ /* \\' */ , 1");
  });
});

describe('Executable comments: under noBackslashEscapes, toPositional rejects a placeholder that a server in the default mode reads past a hidden */', () => {
  const options = { sqlMode: noBackslashEscapes };
  const rejected: {
    name: string;
    sql: string;
    values?: SqlValue[] | Record<string, SqlValue>;
    error: { name: string; message: string };
  }[] = [
    {
      name: 'a question mark past a quote after three backslashes, which that server reads as escaped',
      sql: 'SELECT 0 , ? /*! /*!50700 , ? "*/" " */ , \'x\\\\\\\'\' , ?',
      values: ['a', 'b', 'c'],
      error: hiddenCommentDelimiterAt('*/', 31),
    },
    {
      name: 'a name past a quote after a backslash',
      sql: 'SELECT 0 , :a /*! /*!50700 , :b "*/" " */ , \'x\\\'\' , :c',
      values: { a: 1, b: 2, c: 3 },
      error: hiddenCommentDelimiterAt('*/', 33),
    },
    {
      name: 'the only question mark, even without values',
      sql: 'SELECT 0 /*! /*!50700 "*/" " */ , \'x\\\'\' , ?',
      error: hiddenCommentDelimiterAt('*/', 23),
    },
    {
      name: 'a question mark past a /*/* in a versioned comment that MariaDB skips, which format reads in a double-quoted string',
      sql: "SELECT 0/*!50700 , ? , $a$ ` $a$  1 /*/* 2, \"! $a$ */\" /*M!!100100   */ */ , CONCAT('*\\\\\\'' , ?)",
      values: ['a', 'b'],
      error: hiddenCommentDelimiterAt('/*', 36),
    },
    {
      name: 'a question mark past a */ that only that server reads in a string, which opens at a quote after a backslash',
      sql: "SELECT ? , 0 /*! /*!50700 ? '\\'*/' ' /*!99999 */ */ , \"a\\\"\" , ?",
      values: ['a', 'b'],
      error: hiddenCommentDelimiterAt('*/', 31),
    },
    {
      name: 'a name past a */ that only that server reads in a string',
      sql: "SELECT :a , 0 /*! /*!50700 :b '\\'*/' ' /*!99999 */ */ , \"a\\\"\" , :c",
      values: { a: 1, b: 2, c: 3 },
      error: hiddenCommentDelimiterAt('*/', 33),
    },
    {
      name: 'the only question mark past a */ that only that server reads in a string, even without values',
      sql: "SELECT 0 /*! /*!50700 '\\'*/' ' /*!99999 */ */ , \"a\\\"\" , ?",
      error: hiddenCommentDelimiterAt('*/', 25),
    },
    {
      name: 'a question mark that this server reads past a */*, after a */ that only it reads in a string',
      sql: "SELECT ? , 'a\\'' , 0 /*!99997 /*+ '*/' ''*/* 2 , ?",
      values: ['a', 'b'],
      error: hiddenCommentDelimiterAt('*/', 35),
    },
  ];
  const converted: { name: string; sql: string }[] = [
    {
      name: 'the hidden */',
      sql: 'SELECT 0 , ? /*! /*!50700 , ? "*/" " */ , \'x\\\'\' , 1',
    },
    {
      name: 'a */ that only that server reads in a string',
      sql: "SELECT ? , 0 /*! /*!50700 ? '\\'*/' ' /*!99999 */ */ , \"a\\\"\" , 1",
    },
    {
      name: 'a */ in a line comment, past which a question mark stands only in a MariaDB comment that MySQL reads as plain,',
      sql: 'SELECT ? , ? AS a /*M! -- */ /*M! ? */ /*\n , 2 AS c */ , 1 AS b',
    },
  ];

  for (const { name, sql, values, error } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(() => toPositional(sql, values, options), error);
    });

  for (const { name, sql } of converted)
    it(`should convert the placeholders before ${name} when that server reads none past it`, () => {
      const actual = toPositional(sql, ['a', 'b'], options);

      assert.deepStrictEqual(actual, { sql, values: ['a', 'b'] });
    });
});

describe('Executable comments: past a hidden */, the readings toPositional adds last keep every error that came first', () => {
  const kept: {
    name: string;
    call: () => unknown;
    error: { name: string; message: string };
  }[] = [
    {
      name: 'a /*/ that a server ends a MariaDB comment at, before a placeholder past a later */* in toPositional',
      call: () =>
        toPositional(
          "SELECT0 /*M! , ?? /*/*/ 2 , $$  , ? , '$a$ ! ,''' */ */ /* \" a */ $ , ?",
          [1, 2, 3]
        ),
      error: overlappingCommentStartAt(18),
    },
    {
      name: 'a placeholder in a MariaDB comment that MySQL reads as plain, for a value left over past a later */*',
      call: () =>
        format(
          "SELECT 0 /* */ */#$$ ? \"\n /*M!!100100 #-- x /*/*\n /*M! , ?*/*/* , ?  -- */\n */ , '! #'",
          [1, 2, 3]
        ),
      error: placeholderInPlainMariaDbCommentAt(57, 50),
    },
    {
      name: 'a placeholder in a MariaDB comment that MySQL reads as plain, before dollar-quoted text that a */* ends a reversed comment in',
      call: () =>
        toPositional(
          'SELECT /*+ BKA(t) */ 1 /*!!100000 2 /*M! , ? */* $$  */*/ 2 + ?',
          [1, 2]
        ),
      error: placeholderInPlainMariaDbCommentAt(43, 36),
    },
    {
      name: 'a placeholder in a MariaDB comment that MySQL reads as plain, after dollar-quoted text in an optimizer hint past whose */ no server reads a placeholder',
      call: () =>
        toPositional(
          "SELECT 0 /*+ $$ */* /*+ /*M! '*/' + ? */* 2 */ /*M! ? */*",
          [1, 2]
        ),
      error: placeholderInPlainMariaDbCommentAt(52, 47),
    },
    {
      name: 'a */ that a string hides in a versioned comment, for a placeholder that a server reads past a */ in dollar-quoted text inside a later one, before a placeholder in a MariaDB comment that MySQL reads as plain',
      call: () =>
        toPositional("SELECT /*!80000 '*/ #'/*M! ? */*/*!99999 /$$ '*/ ?", []),
      error: hiddenCommentDelimiterAt('*/', 17),
    },
    {
      name: 'a */ in dollar-quoted text inside a MariaDB comment, past which MySQL reads a placeholder, before a placeholder in an earlier MariaDB comment that MySQL reads as plain',
      call: () => toPositional("SELECT /*M! ? */* /*M! $$ '*/ ?", []),
      error: dollarQuotedCommentDelimiterAt('*/', 27),
    },
    {
      name: 'a quote after a backslash under noBackslashEscapes, past a hidden */ that a server in the default mode reads past',
      call: () =>
        toPositional(
          "SELECT ? AS x , 0 /*M!!100100 /*/* `? */` 1 */ , 'a\\'b' , ?",
          [1, 2],
          { sqlMode: noBackslashEscapes }
        ),
      error: ambiguousQuoteAt(52),
    },
    {
      name: 'a quote after a backslash under noBackslashEscapes, for a value left over past a hidden */',
      call: () =>
        format(
          "SELECT ? AS x , 0 /*M!!100100 /*/* `? */` 1 */ , 'a\\'b' , ?",
          [1, 2, 3],
          { sqlMode: noBackslashEscapes }
        ),
      error: ambiguousQuoteAt(52),
    },
    {
      name: 'a */ that noBackslashEscapes reads in a string, past an earlier one that only a server in the default mode reads in a string',
      call: () =>
        toPositional(
          'SELECT 0 , ? /*!90000 /*+ 1 "\\"*/" 1 */* , \'x\\\\\\\'\' , ?',
          [1, 2],
          { sqlMode: noBackslashEscapes }
        ),
      error: hiddenCommentDelimiterAt('*/', 37),
    },
  ];
  const converted: { name: string; sql: string; values: SqlValue[] }[] = [
    {
      name: 'the placeholder before a hint whose dollar-quoted text holds a name, when every server reads a comment after its */*',
      sql: "SELECT ? /*+ 'x' $a$ :c */*/* + ?",
      values: ['a'],
    },
    {
      name: 'a query whose only question mark each server reads in a string or a hash comment, past the comments that end inside dollar-quoted text with no closing tag',
      sql: "SELECT /*!99999 $$ /*!10010 */ /*!80000 '*/ */ # ?",
      values: [],
    },
  ];

  for (const { name, call, error } of kept)
    it(`should reject first ${name}`, () => {
      assert.throws(call, error);
    });

  for (const { name, sql, values } of converted)
    it(`should convert ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, { sql, values });
    });
});

describe('Executable comments: toPositional writes no value, so it rejects no value', () => {
  it('should keep the values of placeholders inside an optimizer hint and an executable comment', () => {
    const actual = toPositional(
      'SELECT /*+ MAX_EXECUTION_TIME(:limit) */ /*!99999 :note */ 1',
      { limit: '*/', note: '/*' }
    );

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(?) */ /*!99999 ? */ 1',
      values: ['*/', '/*'],
    });
  });
});

describe('MariaDB executable comments: the placeholders inside are replaced', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    expected: string;
  }[] = [
    {
      name: 'a value inside a comment without a version, before one after it',
      sql: 'SELECT /*M! ? */ ?',
      values: ['a', 'b'],
      expected: "SELECT /*M! 'a' */ 'b'",
    },
    {
      name: 'a value inside a comment with a six-digit version',
      sql: 'SELECT 1 /*M!100500 , ? */',
      values: ['x'],
      expected: "SELECT 1 /*M!100500 , 'x' */",
    },
    {
      name: 'a value inside a comment with a five-digit version',
      sql: 'SELECT 1 /*M!50700 , ? */',
      values: ['x'],
      expected: "SELECT 1 /*M!50700 , 'x' */",
    },
    {
      name: 'a value after digits too few for a version, which MariaDB runs as SQL',
      sql: 'SELECT 1 /*M!12 + ? */',
      values: [3],
      expected: 'SELECT 1 /*M!12 + 3 */',
    },
    {
      name: 'an identifier',
      sql: 'SELECT 1 /*M! , ?? */',
      values: ['name'],
      expected: 'SELECT 1 /*M! , `name` */',
    },
    {
      name: 'a value inside a MariaDB comment nested in an executable comment',
      sql: 'SELECT 1 /*!40101 /*M! , ? */ */',
      values: ['x'],
      expected: "SELECT 1 /*!40101 /*M! , 'x' */ */",
    },
    {
      name: 'a value after a double-quoted identifier under ansiQuotes',
      sql: 'SELECT 1 /*M! , "a", ? */',
      values: ['x'],
      sqlMode: { ansiQuotes: true },
      expected: 'SELECT 1 /*M! , "a", \'x\' */',
    },
    {
      name: 'a value with a backslash under noBackslashEscapes',
      sql: 'SELECT 1 /*M! , ? */',
      values: ['a\\b'],
      sqlMode: noBackslashEscapes,
      expected: "SELECT 1 /*M! , REPLACE('a\\%b', '\\%', LEFT('\\%', 1)) */",
    },
  ];

  for (const { name, sql, values, sqlMode, expected } of cases)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values, { sqlMode });

      assert.strictEqual(actual, expected);
    });
});

describe('MariaDB executable comments: MySQL-only code must count the placeholder inside', () => {
  it('should give the only value to the placeholder inside the comment and leave the one after it as written', () => {
    const actual = format('SELECT /*M! ? */ ?', ['a']);

    assert.strictEqual(actual, "SELECT /*M! 'a' */ ?");
  });
});

describe('MariaDB executable comments: a value that would end or nest the comment is rejected', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    position: number;
  }[] = [
    {
      name: 'a string inside a comment without a version, which MySQL always skips',
      sql: 'SELECT 1 /*M! , ? */',
      values: [breakout],
      position: 16,
    },
    {
      name: 'a string inside a comment with a version',
      sql: 'SELECT 1 /*M!999999 , ? */',
      values: [breakout],
      position: 22,
    },
    {
      name: 'a string inside a comment that never closes, which only the value would end',
      sql: 'SELECT 1 /*M! , ?',
      values: [breakout],
      position: 16,
    },
    {
      name: 'a string that opens a nested comment',
      sql: 'SELECT 1 /*M!999999 , ? */',
      values: ['/*'],
      position: 22,
    },
    {
      name: 'an identifier',
      sql: 'SELECT 1 /*M! , ?? */',
      values: [breakout],
      position: 16,
    },
    {
      name: 'raw SQL',
      sql: 'SELECT 1 /*M! , ? */',
      values: [raw(breakout)],
      position: 16,
    },
    {
      name: 'a string inside a MariaDB comment nested in an executable comment',
      sql: 'SELECT 1 /*!40101 /*M! , ? */ */',
      values: [breakout],
      position: 25,
    },
    {
      name: 'a string inside a MariaDB comment nested in an optimizer hint, which the hint still holds',
      sql: 'SELECT /*+ /*M! ? */ 1',
      values: [breakout],
      position: 16,
    },
    {
      name: 'a string under noBackslashEscapes',
      sql: 'SELECT 1 /*M! , ? */',
      values: ['a*/'],
      sqlMode: noBackslashEscapes,
      position: 16,
    },
    {
      name: 'a string after a double-quoted identifier under ansiQuotes',
      sql: 'SELECT 1 /*M! , "a", ? */',
      values: [breakout],
      sqlMode: { ansiQuotes: true },
      position: 21,
    },
  ];

  for (const { name, sql, values, sqlMode, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values, { unsafe: { expandObjects: true }, sqlMode }),
        commentDelimiterAt(position)
      );
    });
});

describe('MariaDB executable comments: a delimiter hidden in the query rejects the placeholders after it', () => {
  const cases: {
    name: string;
    sql: string;
    sqlMode?: SqlMode;
    delimiter: CommentDelimiter;
    position: number;
  }[] = [
    {
      name: '*/ in a string, which MySQL reads as the end of the comment',
      sql: "SELECT 1 /*M! '*/', ? */",
      delimiter: '*/',
      position: 15,
    },
    {
      name: '*/ in a string, before a placeholder after the comment',
      sql: "SELECT 1 /*M! '*/' */, ?",
      delimiter: '*/',
      position: 15,
    },
    {
      name: '*/ in a string inside a versioned comment',
      sql: "SELECT 1 /*M!999999 '*/', ? */",
      delimiter: '*/',
      position: 21,
    },
    {
      name: '/* in a string inside a versioned comment, which MariaDB nests when it skips the comment',
      sql: "SELECT 1 /*M!999999 '/*' */, ?",
      delimiter: '/*',
      position: 21,
    },
    {
      name: '*/ in a backtick identifier',
      sql: 'SELECT 1 /*M! `*/`, ? */',
      delimiter: '*/',
      position: 15,
    },
    {
      name: '*/ in a hash comment',
      sql: 'SELECT 1 /*M! # */\n, ? */',
      delimiter: '*/',
      position: 16,
    },
    {
      name: '/* in a double-dash comment inside a versioned comment',
      sql: 'SELECT 1 /*M!100000 -- /*\n */, ?',
      delimiter: '/*',
      position: 23,
    },
    {
      name: '/* in a string inside a reversed comment, which MariaDB nests when it skips the comment',
      sql: "SELECT 1 /*M!!999999 '/*' */, ?",
      delimiter: '/*',
      position: 22,
    },
    {
      name: '/* in a string inside a reversed comment that */* ends, which MariaDB nests when it skips the comment',
      sql: "SELECT /*M!!999999 '/*' */* FROM t WHERE id = ?",
      delimiter: '/*',
      position: 20,
    },
    {
      name: '/* in a string inside a comment that */* ends after a version of five digits, which MariaDB nests when it skips the comment',
      sql: "SELECT /*M!12345 '/*' */* ?",
      delimiter: '/*',
      position: 18,
    },
    {
      name: '*/ in a string under noBackslashEscapes',
      sql: "SELECT 1 /*M! '*/', ? */",
      sqlMode: noBackslashEscapes,
      delimiter: '*/',
      position: 15,
    },
    {
      name: '*/ in a double-quoted identifier under ansiQuotes',
      sql: 'SELECT 1 /*M! "*/", ? */',
      sqlMode: { ansiQuotes: true },
      delimiter: '*/',
      position: 15,
    },
  ];

  for (const { name, sql, sqlMode, delimiter, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, ['x'], { sqlMode }),
        hiddenCommentDelimiterAt(delimiter, position)
      );
    });
});

describe('MariaDB executable comments: delimiters that every server reads the same way are accepted', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'a /* string inside a comment without a version, which MySQL never nests and MariaDB always runs',
      sql: "SELECT 1 /*M! , '/*', ? */",
      values: ['x'],
      expected: "SELECT 1 /*M! , '/*', 'x' */",
    },
    {
      name: 'a placeholder before a */ string in the comment',
      sql: "SELECT ?, 1 /*M! , '*/' */",
      values: ['x'],
      expected: "SELECT 'x', 1 /*M! , '*/' */",
    },
    {
      name: 'a value after a MariaDB comment nested in an optimizer hint, whose first */ ends the hint',
      sql: 'SELECT 1 /*+ /*M! x */ + ?',
      values: ['*/'],
      expected: "SELECT 1 /*+ /*M! x */ + '*/'",
    },
    {
      name: 'a value after a comment that */* ends and that holds a /* string after four digits, which are no version',
      sql: "SELECT /*M!1234 '/*' */* ?",
      values: [1],
      expected: "SELECT /*M!1234 '/*' */* 1",
    },
  ];

  for (const { name, sql, values, expected } of cases)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('MariaDB executable comments: a placeholder in the version is rejected', () => {
  const rejected = [
    {
      name: 'a number that writes the whole version',
      sql: 'SELECT * FROM users WHERE id > 0 /*M!? AND id = 1 */',
      values: [110000],
      position: 37,
    },
    {
      name: 'a number that completes a five-digit version',
      sql: 'SELECT 1 /*M!1000? + 1 */',
      values: [0],
      position: 17,
    },
    {
      name: 'a number that adds a sixth digit to the version',
      sql: 'SELECT * FROM users /*M!10000? WHERE id = 1 */',
      values: [0],
      position: 29,
    },
    {
      name: 'a number written before the version digits',
      sql: 'SELECT 1 /*M!?0000 + 1 */',
      values: [1],
      position: 13,
    },
    {
      name: 'a number that writes the whole version of a reversed comment',
      sql: 'SELECT * FROM users WHERE id > 0 /*M!!? AND id = 1 */',
      values: [110000],
      position: 38,
    },
    {
      name: 'a number that completes the five-digit version of a reversed comment',
      sql: 'SELECT 1 /*M!!1000? + 1 */',
      values: [0],
      position: 18,
    },
    {
      name: 'a number that adds a sixth digit to the version of a reversed comment',
      sql: 'SELECT * FROM users /*M!!10000? WHERE id = 1 */',
      values: [0],
      position: 30,
    },
  ];

  for (const { name, sql, values, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values),
        placeholderInVersionAt(position)
      );
    });

  it('should bind a placeholder that a space separates from the version', () => {
    const actual = format(
      'SELECT * FROM users WHERE id > 0 /*M!100000 AND id = ? */',
      [1]
    );

    assert.strictEqual(
      actual,
      'SELECT * FROM users WHERE id > 0 /*M!100000 AND id = 1 */'
    );
  });
});

describe('MariaDB executable comments: a comment that */* ends stays the plain comment MySQL reads', () => {
  const bound = [
    {
      name: 'the placeholders after a comment that every server ends right before *',
      sql: 'SELECT /*M! STRAIGHT_JOIN */* FROM t WHERE id = ?, ?',
      values: [7, 8],
      expected: 'SELECT /*M! STRAIGHT_JOIN */* FROM t WHERE id = 7, 8',
    },
    {
      name: 'only the placeholder after a comment that every server ends right before *',
      sql: 'SELECT /*M! ? */* FROM t WHERE id = ?',
      values: [7],
      expected: 'SELECT /*M! ? */* FROM t WHERE id = 7',
    },
    {
      name: 'the placeholders after a comment that */* ends and that holds /* in a string',
      sql: "SELECT /*M! '/*' */* FROM t WHERE id = ?",
      values: [7],
      expected: "SELECT /*M! '/*' */* FROM t WHERE id = 7",
    },
    {
      name: 'a value in a comment that */* ends but in which a hint opens right after the marker',
      sql: 'SELECT 1 /*M!/*+ ? */*',
      values: [5],
      expected: 'SELECT 1 /*M!/*+ 5 */*',
    },
    {
      name: 'a value when a space separates the end of the comment and *',
      sql: 'SELECT 1 /*M! + 0 */ * ?',
      values: [2],
      expected: 'SELECT 1 /*M! + 0 */ * 2',
    },
  ];

  for (const { name, sql, values, expected } of bound)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should reject in toPositional a name inside a comment that every server ends right before *, since MariaDB may run the comment', () => {
    assert.throws(
      () =>
        toPositional('SELECT /*M! :a */* FROM t WHERE id = :id', {
          a: 'A',
          id: 7,
        }),
      placeholderInPlainMariaDbCommentAt(12, 7)
    );
  });

  it('should reject a value after */* that ends a comment nested in a MariaDB one, which format still reads as SQL', () => {
    assert.throws(
      () => format('SELECT 1 /*M! /*! 2 */* ?, 3 */, ?', [1, 2]),
      overlappingCommentEndAt(20)
    );
  });
});

describe('MariaDB executable comments: a placeholder inside a comment that */* ends is rejected, since MariaDB may run the comment that MySQL reads as plain', () => {
  const rejected = [
    {
      name: 'a value left for a placeholder inside the comment',
      sql: 'SELECT /*M! ? */* FROM t WHERE id = ?',
      values: [7, 8],
      position: 12,
      opener: 7,
    },
    {
      name: 'a value left over that the placeholder after the comment would take in place of the one inside',
      sql: 'UPDATE t SET a = ? /*M! , b = ? */* , c = ?',
      values: [1, 2, 3],
      position: 30,
      opener: 19,
    },
    {
      name: 'a value left for an identifier placeholder inside the comment',
      sql: 'SELECT /*M! ?? */* FROM t',
      values: ['a'],
      position: 12,
      opener: 7,
    },
    {
      name: 'a value left for a placeholder inside a versioned comment, which MariaDB runs from that version on',
      sql: 'SELECT 0 /*M!100100 , ? */* 2',
      values: ['x'],
      position: 22,
      opener: 9,
    },
    {
      name: 'a value left for a placeholder inside a reversed comment, which MariaDB 13.0 runs before that version',
      sql: 'SELECT 0 /*M!!999999 , ? */* 2',
      values: ['x'],
      position: 23,
      opener: 9,
    },
    {
      name: 'a value left for a placeholder inside the comment, where /*/* is only text in a string',
      sql: "SELECT '/*/*' , /*M! ? */* 1",
      values: ['x'],
      position: 21,
      opener: 16,
    },
    {
      name: 'a value left for a placeholder inside the comment, past a */* where no other placeholder follows',
      sql: 'SELECT  0 , ??? , ? /*! , ? /*M!999999 , ?*/*/*',
      values: ['a', 'b', 'c'],
      position: 41,
      opener: 28,
    },
    {
      name: 'a value left for a placeholder inside the comment, in an executable comment that runs',
      sql: 'SELECT 0 /*! 1 /*M! , ? */* */',
      values: ['x'],
      position: 22,
      opener: 15,
    },
    {
      name: 'a value left for a placeholder inside the comment, after a MariaDB comment whose */ no * follows',
      sql: 'SELECT /*M! 1 */ , /*M! ? */* 2',
      values: ['x'],
      position: 24,
      opener: 19,
    },
    {
      name: 'a value left for a placeholder inside the comment, after a string in it that holds /*M!',
      sql: "SELECT /*M! '/*M!' ? */* 1",
      values: ['x'],
      position: 19,
      opener: 7,
    },
  ];
  const rejectedInToPositional = [
    {
      name: 'the placeholder inside a versioned comment, which MariaDB binds the value to where toPositional binds it to a later one',
      sql: 'SELECT 10 /*M!100100 + ? */* 2 AS c /*!99999 , ? AS z */',
      values: [7],
      position: 23,
      opener: 10,
    },
    {
      name: 'three question marks inside the comment, each a parameter to MariaDB',
      sql: 'SELECT /*M! ??? */* FROM t WHERE id = ?',
      values: [7],
      position: 12,
      opener: 7,
    },
    {
      name: 'a placeholder inside the comment when no other one follows',
      sql: 'SELECT /*M! ? */*',
      values: [7],
      position: 12,
      opener: 7,
    },
    {
      name: 'a placeholder between two $tag$ inside the comment, which MariaDB reads as names',
      sql: 'SELECT /*M! $a$ ? $a$ */* 1',
      values: [7],
      position: 16,
      opener: 7,
    },
    {
      name: 'a placeholder inside the second of two such comments, in the error of that comment',
      sql: 'SELECT 0 /*M! 1 */* 1, /*M! ? */* 2',
      values: [7],
      position: 28,
      opener: 23,
    },
    {
      name: 'a placeholder inside the comment, after a MariaDB comment whose */ no * follows',
      sql: 'SELECT /*M! 1 */ , /*M! ? */* 2',
      values: [7],
      position: 24,
      opener: 19,
    },
    {
      name: 'a name inside the comment, after a quoted name in it that holds /*M!',
      sql: 'SELECT /*M! `/*M!` :a */* 1',
      values: { a: 1 },
      position: 19,
      opener: 7,
    },
  ];

  for (const { name, sql, values, position, opener } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  for (const { name, sql, values, position, opener } of rejectedInToPositional)
    it(`should reject in toPositional ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  it('should reject a value left over in the error of a placeholder that a server reads past a /*/ right before *, ahead of the error of the placeholder inside the comment', () => {
    assert.throws(
      () =>
        format('SELECT 0 /*M! ? */* 1 /*+ a , ?/*/* 2 , ? -- */ */', [1, 2]),
      overlappingCommentStartAt(31)
    );
  });

  it('should reject a value left over in the error of a hidden */ past the comment, before a placeholder inside it, as toPositional does', () => {
    const sql = 'SELECT /*M! ? */* 1 /*+ -- */ /*!99999 " */ , ?';

    assert.throws(() => format(sql, ['x']), hiddenCommentDelimiterAt('*/', 27));
    assert.throws(
      () => toPositional(sql, ['x']),
      hiddenCommentDelimiterAt('*/', 27)
    );
  });
});

describe('MariaDB executable comments: a comment that */* ends inside a /*! comment that every MariaDB skips is the plain comment that every server reads', () => {
  const accepted = [
    {
      name: 'from 50700',
      sql: 'SELECT 0 /*!50700 /*M!100100 , ? */*/',
    },
    {
      name: 'to 99999',
      sql: 'SELECT 0 /*!99999 /*M! , ? */*/',
    },
    {
      name: 'of six digits',
      sql: 'SELECT 0 /*!050700 /*M!100100 , ? */*/',
    },
    {
      name: 'after a comment nested in it',
      sql: 'SELECT 0 /*!99999 /* x */ /*M! , ? */*/',
    },
    {
      name: 'after a division in it',
      sql: 'SELECT 0 /*!50700 1 / 2 /*M! , ? */*/',
    },
    {
      name: 'that a later MariaDB would run alone',
      sql: 'SELECT 0 /*!99999 /*M!999999 , ? */*/',
    },
    {
      name: 'that no */ ends',
      sql: 'SELECT 0 /*!50700 /*M! , ? */*',
    },
    {
      name: 'whose second nested comment no */ ends',
      sql: 'SELECT 0 /*!50700 /*M! , ? */* /*',
    },
    {
      name: 'whose second nested comment ends the query',
      sql: 'SELECT 0 /*!50700 /*M! , ? */* /* x */',
    },
    {
      name: 'whose second nested comment opens at a /*/ that no */ follows',
      sql: 'SELECT 0 /*!50700 /*M! , ? */* /*/',
    },
    {
      name: 'that opens right after a multiplication',
      sql: 'SELECT 2 */*!50700 /*M! , ? */* 3 */ 4',
    },
    {
      name: 'to 99999 that opens right after a multiplication',
      sql: 'SELECT 2 */*!99999 /*M! , ? */* 3 */ 4',
    },
    {
      name: 'that opens right after a multiplication, past another such comment',
      sql: 'SELECT 2 */*!99999 /*M! , ? */* 3 */ , 4 */*!50700 /*M! , ? */* 5 */',
    },
    {
      name: 'that opens right after *, past a */* that ends an executable comment',
      sql: 'SELECT 0 /*! 1 */* /* c */ */*!50700 /*M! + ? */* 3 */ 4',
    },
    {
      name: 'that opens right after a multiplication, past a quote after a backslash',
      sql: "SELECT 'a\\'' , 2 */*!99999 /*M! , ? */* 3 */ 4",
    },
  ];
  const rejected = [
    {
      name: 'a /*! comment before 50700, which MariaDB runs',
      sql: 'SELECT 0 /*!50699 /*M! , ? */*/',
      position: 25,
      opener: 18,
    },
    {
      name: 'a /*! comment from 100000, which MariaDB 10.0 and later run',
      sql: 'SELECT 0 /*!100000 /*M! , ? */*/',
      position: 26,
      opener: 19,
    },
    {
      name: 'a /*!99997 comment, which a MariaDB with Galera runs',
      sql: 'SELECT 0 /*!99997 /*M! , ? */*/',
      position: 25,
      opener: 18,
    },
    {
      name: 'the end of the skipped comment',
      sql: 'SELECT 0 /*!99999 */ /*M! , ? */*',
      position: 28,
      opener: 21,
    },
    {
      name: 'a MariaDB comment, which MariaDB runs',
      sql: 'SELECT 0 /*M!50700 /*M! , ? */* */',
      position: 26,
      opener: 19,
    },
    {
      name: 'a /*!99997 comment that opens right after a multiplication, which a MariaDB with Galera runs',
      sql: 'SELECT 2 */*!99997 /*M! , ? */* 3 */ 4',
      position: 26,
      opener: 19,
    },
  ];
  const rejectedPastNoSkippedComment = [
    {
      name: 'a division right before !50700, which opens no comment',
      sql: 'SELECT 10 / !50700 /*M! , ? */* 2',
      position: 26,
      opener: 19,
    },
    {
      name: 'a slash right before -!50700',
      sql: 'SELECT 10 /-!50700 /*M! , ? */* 2',
      position: 26,
      opener: 19,
    },
    {
      name: 'a slash right before +!99999',
      sql: 'SELECT 10 /+!99999 /*M! , ? */* 2',
      position: 26,
      opener: 19,
    },
    {
      name: 'the */ of an executable comment that MariaDB runs, right before *!50700',
      sql: 'SELECT 0 /*!50000 1 */*!50700 /*M! , ? */* 2',
      position: 37,
      opener: 30,
    },
    {
      name: 'the */ of an optimizer hint, right before *!50700',
      sql: 'SELECT 0 /*+ 1 */*!50700 /*M! , ? */* 2',
      position: 32,
      opener: 25,
    },
    {
      name: 'the */ of a /*! comment that every MariaDB skips, right before *!50700',
      sql: 'SELECT 0 /*!99999 1 */*!50700 /*M! , ? */* 2',
      position: 37,
      opener: 30,
    },
    {
      name: 'the */ of an executable comment that MariaDB runs, right before *!50700, past a /*! comment that every MariaDB skips and that opens right after a multiplication',
      sql: 'SELECT 2 */*!99999 /*M! , ? */* 3 */ , /*!50000 4 */*!50700 /*M! , ? */* 5',
      position: 67,
      opener: 60,
    },
  ];
  const pastQuoteAfterBackslash =
    "SELECT 0 /*!99999 2 */*2 , 'x\\'' /*/*/*!99999 /*M! , ? */*3 , '*/' AS c";
  const pastQuoteAfterTwoBackslashes =
    "SELECT 'a\\\\' , 2 */*!99999 /*M! , ? */* 3 */ 4";

  for (const { name, sql } of accepted)
    it(`should leave a value over for a placeholder inside a comment in a /*! comment ${name}`, () => {
      const actual = format(sql, ['x']);

      assert.strictEqual(actual, sql);
    });

  for (const { name, sql } of accepted)
    it(`should convert in toPositional no placeholder inside a comment in a /*! comment ${name}`, () => {
      const actual = toPositional(sql, [7]);

      assert.deepStrictEqual(actual, { sql, values: [] });
    });

  it('should convert in toPositional the names outside a comment that */* ends, past a MariaDB comment that MariaDB runs', () => {
    const actual = toPositional('SELECT /*M! :a */ , /*M! 1 */* , :b', {
      a: 1,
      b: 2,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*M! ? */ , /*M! 1 */* , ?',
      values: [1, 2],
    });
  });

  it('should convert in toPositional the name outside a comment that */* ends, before a MariaDB comment that no */ ends', () => {
    const actual = toPositional('SELECT /*M! 1 */* , :b /*M!', { b: 2 });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT /*M! 1 */* , ? /*M!',
      values: [2],
    });
  });

  for (const { name, sql, position, opener } of rejected)
    it(`should reject a value left for a placeholder inside a comment in ${name}`, () => {
      assert.throws(
        () => format(sql, ['x']),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  for (const { name, sql, position, opener } of rejectedPastNoSkippedComment)
    it(`should reject a value left for a placeholder inside a comment after ${name}`, () => {
      assert.throws(
        () => format(sql, ['x']),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  for (const { name, sql, position, opener } of rejectedPastNoSkippedComment)
    it(`should reject in toPositional a placeholder inside a comment after ${name}`, () => {
      assert.throws(
        () => toPositional(sql, [7]),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  it('should reject a value left under noBackslashEscapes for a placeholder inside a comment in a /*! comment that opens right after * past a quote after a backslash, where a server in the default mode ends a comment at that */', () => {
    assert.throws(
      () =>
        format(pastQuoteAfterBackslash, ['x'], { sqlMode: noBackslashEscapes }),
      placeholderInPlainMariaDbCommentAt(53, 46)
    );
  });

  it('should convert in toPositional under noBackslashEscapes no placeholder inside a comment in a /*! comment that opens right after a multiplication, before a quote after a backslash', () => {
    const sql = "SELECT 2 */*!99999 /*M! , ? */* 3 */ 4 , 'a\\''";
    const actual = toPositional(sql, [7], { sqlMode: noBackslashEscapes });

    assert.deepStrictEqual(actual, { sql, values: [] });
  });

  it('should leave a value over under noBackslashEscapes for a placeholder inside a comment in a /*! comment that opens right after a multiplication, past a quote after an even number of backslashes, which both modes read alike', () => {
    const actual = format(pastQuoteAfterTwoBackslashes, ['x'], {
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(actual, pastQuoteAfterTwoBackslashes);
  });

  it('should convert in toPositional under noBackslashEscapes no placeholder inside a comment in a /*! comment that opens right after a multiplication, past a quote after an even number of backslashes, which both modes read alike', () => {
    const actual = toPositional(pastQuoteAfterTwoBackslashes, [7], {
      sqlMode: noBackslashEscapes,
    });

    assert.deepStrictEqual(actual, {
      sql: pastQuoteAfterTwoBackslashes,
      values: [],
    });
  });

  it('should reject in toPositional under noBackslashEscapes a placeholder inside a comment in a /*! comment that opens right after * past a quote after a backslash, where a server in the default mode ends a comment at that */', () => {
    assert.throws(
      () =>
        toPositional(pastQuoteAfterBackslash, [7], {
          sqlMode: noBackslashEscapes,
        }),
      placeholderInPlainMariaDbCommentAt(53, 46)
    );
  });
});

describe('MariaDB executable comments: a comment that */* ends inside an optimizer hint is the plain comment that every server reads', () => {
  const accepted = [
    {
      name: 'with no */* after it',
      sql: 'SELECT 1 /*+ a /*M! + ? */* 4',
    },
    {
      name: 'before a second */*',
      sql: 'SELECT 1 /*+ a /*M! , ? */* 2 /*!80000 , 3 */* 4',
    },
    {
      name: 'that opens right after a multiplication',
      sql: 'SELECT 2 */*+ /*M! , ? */* 3',
    },
  ];

  for (const { name, sql } of accepted)
    it(`should leave a value over for a placeholder inside a comment in an optimizer hint ${name}`, () => {
      const actual = format(sql, ['x']);

      assert.strictEqual(actual, sql);
    });

  for (const { name, sql } of accepted)
    it(`should convert in toPositional no placeholder inside a comment in an optimizer hint ${name}`, () => {
      const actual = toPositional(sql, [7]);

      assert.deepStrictEqual(actual, { sql, values: [] });
    });
});

describe('MariaDB executable comments: past a */* or /*/ at which MariaDB ends a comment, a placeholder inside a comment that */* ends is rejected', () => {
  const rejectedInToPositional = [
    {
      name: 'past the */* of a /*! comment that every MariaDB skips',
      sql: 'SELECT 1 /*!80000 , 2 */* 3 /*M! + ?*/* 4 , ?',
      values: [1, 2],
      position: 35,
      opener: 28,
    },
    {
      name: 'past a /*/ in an optimizer hint, which MariaDB reads as a plain comment',
      sql: 'SELECT 1 /*+ a /*/ , 2 /*M! + ?*/* 3 , ?',
      values: [1, 2],
      position: 30,
      opener: 23,
    },
    {
      name: 'where toPositional would bind the value to a later placeholder that no server reads',
      sql: 'SELECT 10 /*!80000 , 1 */* 1 /*M!100100 + ? */* 2 AS c /*!99999 , ? AS z */',
      values: [7],
      position: 42,
      opener: 29,
    },
    {
      name: 'past a */*, when MariaDB runs that comment before 13.0, as a reversed one',
      sql: 'SELECT /*! DISTINCT */ 0 /*!80000 */* /*M!!100100 , ?*/* 2 , ?  -- */ */ /* # */',
      values: [7],
      position: 52,
      opener: 38,
    },
    {
      name: 'past a */*, given as a name',
      sql: 'SELECT 1 /*!80000 , 2 */* 3 /*M! + :a */* 4',
      values: { a: 1 },
      position: 35,
      opener: 28,
    },
  ];
  const rejected = [
    {
      name: 'past a /*/ right before *, which MariaDB reads as SQL',
      sql: 'SELECT 1 /*+ a /*/* 3 /*M! + ?*/* 4',
      position: 29,
      opener: 22,
    },
    {
      name: 'past the */* of an optimizer hint',
      sql: 'SELECT 1 /*+ a */* 3 /*M! + ?*/* 4',
      position: 28,
      opener: 21,
    },
    {
      name: 'inside a /*!99997 comment, which a MariaDB with Galera runs',
      sql: 'SELECT 1 /*!80000 , 2 */* 3 /*!99997 + 5 /*M! + ?*/* 6 */ , 4',
      position: 48,
      opener: 41,
    },
    {
      name: 'inside a /*! comment that MariaDB runs, past the */* of one it skips in it',
      sql: 'SELECT 1 /*!50000 , 2 /*!80000 , 3 */* 4 /*M! , ? */* 5 */ , 6',
      position: 48,
      opener: 41,
    },
    {
      name: 'past a */*, when only a later MariaDB reaches the version of that comment',
      sql: 'SELECT 1 /*!80000 , 2 */* 3 /*M!999999 + ?*/* 4',
      position: 41,
      opener: 28,
    },
    {
      name: 'past a */* nested in a /*!99997 comment, where the */ right after it ends that comment instead of opening a hint',
      sql: "SELECT 1 /*!99997 , 2 /*! c */*/*+ b /*M! '?' , ? */* 4",
      position: 48,
      opener: 37,
    },
  ];

  for (const { name, sql, values, position, opener } of rejectedInToPositional)
    it(`should reject in toPositional a placeholder inside a comment ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  for (const { name, sql, position, opener } of rejected)
    it(`should reject in toPositional a placeholder inside a comment ${name}`, () => {
      assert.throws(
        () => toPositional(sql, [7]),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  for (const { name, sql, position, opener } of rejected)
    it(`should reject a value left for a placeholder inside a comment ${name}`, () => {
      assert.throws(
        () => format(sql, ['x']),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });
});

describe('MariaDB executable comments: past a */* or /*/ at which MariaDB ends a comment, a comment that */* ends where no MariaDB runs it is the plain comment that every server reads', () => {
  const accepted = [
    {
      name: 'inside a /*! comment that every MariaDB skips',
      sql: 'SELECT 1 /*!80000 , 2 */* 3 /*!80000 + 5 /*M! + ?*/* 6 */ , 4',
      values: ['x'],
      expected: 'SELECT 1 /*!80000 , 2 */* 3 /*!80000 + 5 /*M! + ?*/* 6 */ , 4',
      positional: [],
    },
    {
      name: 'inside an optimizer hint',
      sql: 'SELECT 1 /*!80000 , 2 */* 3 /*+ a /*M! + ?*/* 4',
      values: ['x'],
      expected: 'SELECT 1 /*!80000 , 2 */* 3 /*+ a /*M! + ?*/* 4',
      positional: [],
    },
    {
      name: 'inside a comment that MariaDB nests at a /*/',
      sql: 'SELECT ? /*M!100100 , 1 /*/ , 2 /*!50000 /*M! , ? */* 3 */ , 4',
      values: ['x', 'y'],
      expected:
        "SELECT 'x' /*M!100100 , 1 /*/ , 2 /*!50000 /*M! , ? */* 3 */ , 4",
      positional: ['x'],
    },
    {
      name: 'inside a /*! comment that every MariaDB skips, opened by the second / of a */*/',
      sql: 'SELECT 1 /*!50000 , 2 */*/*!80000 , 3 /*M!100100 , ? */* 4 */ , 5',
      values: ['x'],
      expected:
        'SELECT 1 /*!50000 , 2 */*/*!80000 , 3 /*M!100100 , ? */* 4 */ , 5',
      positional: [],
    },
  ];

  for (const { name, sql, values, expected } of accepted)
    it(`should leave a value over for a placeholder inside a comment ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  for (const { name, sql, values, positional } of accepted)
    it(`should convert in toPositional no placeholder inside a comment ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, { sql, values: positional });
    });
});

describe('MariaDB executable comments: a comment that is not one keeps its placeholders as written', () => {
  const cases = [
    {
      name: 'a plain comment that starts with a space before M!',
      sql: 'SELECT 1 /* M! ? */, ?',
      expected: "SELECT 1 /* M! ? */, 'x'",
    },
    {
      name: 'a plain comment that holds M! after another character',
      sql: 'SELECT 1 /*xM! ? */, ?',
      expected: "SELECT 1 /*xM! ? */, 'x'",
    },
    {
      name: 'a lowercase m, which MariaDB reads as a plain comment',
      sql: 'SELECT 1 /*m! ? */, ?',
      expected: "SELECT 1 /*m! ? */, 'x'",
    },
    {
      name: 'a space between M and !, which MariaDB reads as a plain comment',
      sql: 'SELECT 1 /*M ! ? */, ?',
      expected: "SELECT 1 /*M ! ? */, 'x'",
    },
    {
      name: 'a string that holds /*M!',
      sql: "SELECT '/*M! ? */', ?",
      expected: "SELECT '/*M! ? */', 'x'",
    },
  ];

  for (const { name, sql, expected } of cases)
    it(`should bind only the placeholder outside ${name}`, () => {
      const actual = format(sql, ['x']);

      assert.strictEqual(actual, expected);
    });

  it('should convert only the name outside a lowercase /*m! comment', () => {
    const actual = toPositional('SELECT 1 /*m! :a */, :b', { a: 'A', b: 'B' });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT 1 /*m! :a */, ?',
      values: ['B'],
    });
  });
});

describe('MariaDB executable comments: toPositional converts the placeholders inside', () => {
  const cases: {
    name: string;
    sql: string;
    values: object;
    expected: PositionalQuery;
  }[] = [
    {
      name: 'a name inside a comment without a version, before one after it',
      sql: 'SELECT /*M! :a AS a, */ :b AS b',
      values: { a: 'A', b: 'B' },
      expected: { sql: 'SELECT /*M! ? AS a, */ ? AS b', values: ['A', 'B'] },
    },
    {
      name: 'a name inside a comment with a version',
      sql: 'SELECT /*M!100500 :a AS a, */ :b AS b',
      values: { a: 'A', b: 'B' },
      expected: {
        sql: 'SELECT /*M!100500 ? AS a, */ ? AS b',
        values: ['A', 'B'],
      },
    },
    {
      name: 'an identifier name',
      sql: 'SELECT /*M! ::column, */ 1',
      values: { column: 'email' },
      expected: { sql: 'SELECT /*M! ??, */ 1', values: ['email'] },
    },
    {
      name: 'a value that holds */, since toPositional writes no value',
      sql: 'SELECT 1 /*M! , :note */',
      values: { note: '*/' },
      expected: { sql: 'SELECT 1 /*M! , ? */', values: ['*/'] },
    },
  ];

  for (const { name, sql, values, expected } of cases)
    it(`should convert ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, expected);
    });
});

describe('Executable comments: toPositional rejects a placeholder that a server skips where a ? it leaves as written may take its value', () => {
  const namedValues = { 0: 'C', a: 'A', b: 'B' };
  const rejected: {
    name: string;
    sql: string;
    values: object;
    sqlMode?: SqlMode;
    error: { name: string; message: string };
  }[] = [
    {
      name: 'a placeholder inside an optimizer hint, before a ? in dollar-quoted text that MySQL 8.0 and MariaDB read as SQL',
      sql: 'SELECT 1 /*+ , ? */ $a$ , ? , 2 $a$',
      values: ['A'],
      error: skippedPlaceholderAt(15, 26, 'MySQL'),
    },
    {
      name: 'a name inside a /*!99999 comment, before a ? past dollar-quoted text that never closes',
      sql: 'SELECT :a AS a /*!99999 , :b AS b */ , 1 $t$ , ? AS c',
      values: namedValues,
      error: skippedPlaceholderAt(26, 47, 'MySQL'),
    },
    {
      name: 'a name inside a /*M! comment, which MySQL skips',
      sql: 'SELECT :a AS a /*M! , :b AS b */ , 1 $t$ , ? AS c',
      values: namedValues,
      error: skippedPlaceholderAt(22, 43, 'MySQL'),
    },
    {
      name: 'a name inside a /*!50700 comment, which every MariaDB skips',
      sql: 'SELECT :a AS a /*!50700 , :b AS b */ , 1 $t$ , ? AS c',
      values: namedValues,
      error: skippedPlaceholderAt(26, 47, 'MariaDB'),
    },
    {
      name: 'a name inside a /*!!50000 comment, which MariaDB 13.0 and later skip',
      sql: 'SELECT :a AS a /*!!50000 , :b AS b */ , 1 $t$ , ? AS c',
      values: namedValues,
      error: skippedPlaceholderAt(27, 48, 'MariaDB'),
    },
    {
      name: 'an identifier name inside an optimizer hint',
      sql: 'SELECT 1 /*+ , ::a */ $a$ , ? , 2 $a$',
      values: { a: 'A' },
      error: skippedPlaceholderAt(16, 28, 'MySQL'),
    },
    {
      name: 'a placeholder inside an optimizer hint that /*/ ends, before a ? in dollar-quoted text',
      sql: 'SELECT 1 /*+ , ? $a$ $a$/*/ $a$ , ?',
      values: ['A'],
      error: skippedPlaceholderAt(15, 34, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint that */* ends, with a name past it that toPositional converts as servers read it',
      sql: 'SELECT 1 /*+ , :a */* 2 , :b , $a$ , ? $a$',
      values: { a: 'A', b: 'B' },
      error: skippedPlaceholderAt(15, 37, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint under noBackslashEscapes, before dollar-quoted text that holds a quote after a backslash',
      sql: "SELECT 1 /*+ , :a */ $a$ , ? , 'x\\' $a$",
      values: { a: 'A' },
      sqlMode: noBackslashEscapes,
      error: skippedPlaceholderAt(15, 27, 'MySQL'),
    },
    {
      name: 'a placeholder inside a /*M! comment under noBackslashEscapes, before a ? that a server in the default mode reads past a quote after a backslash',
      sql: 'SELECT 0 /*M! , ? , \'\\\' */ */ , "a\\"" , ?',
      values: namedValues,
      sqlMode: noBackslashEscapes,
      error: skippedPlaceholderAt(16, 40, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint after an identifier name, at its position in the query as written',
      sql: 'SELECT ::a , /*+ :b */ $a$ , ? $a$',
      values: namedValues,
      error: skippedPlaceholderAt(17, 29, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint after a long select list that holds another name',
      sql: `SELECT ${'1 , '.repeat(100)}:a , /*+ :b */ $a$ , ? $a$`,
      values: namedValues,
      error: skippedPlaceholderAt(416, 428, 'MySQL'),
    },
    {
      name: 'a name inside the second of two optimizer hints',
      sql: 'SELECT /*+ x */ 1 /*+ , :a */ $a$ , ? , 2 $a$',
      values: namedValues,
      error: skippedPlaceholderAt(24, 36, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint that */* ends, before a ? that MariaDB reads in a /*M! comment that holds a /*/, with no dollar-quoted text',
      sql: 'SELECT 1 /*+ :a */* 2 , ? /*M! , ? /*/* */',
      values: namedValues,
      error: skippedPlaceholderAt(13, 33, 'MariaDB'),
    },
    {
      name: 'a placeholder inside a /*M! comment that holds a /*/, before a ? in dollar-quoted text',
      sql: 'SELECT 0 /*M! ? /*/* $$ ? $$',
      values: ['A'],
      error: skippedPlaceholderAt(14, 24, 'MySQL'),
    },
    {
      name: 'a name inside a /*!99999 comment that a /*/ in it may end, after a ? in dollar-quoted text',
      sql: 'SELECT $a$ ? $a$ , /*!99999 :b /*/ */',
      values: namedValues,
      error: skippedPlaceholderAt(28, 11, 'MySQL'),
    },
    {
      name: 'a name inside a /*!99999 comment, before a $ that MySQL 8.1 and later may read as part of a name after the number before it',
      sql: 'SELECT /*!99999 :b 1.$a$ $a$/*/ $a$ , ?',
      values: namedValues,
      error: skippedPlaceholderAt(16, 38, 'MySQL'),
    },
    {
      name: 'an identifier name inside a /*!50700 comment, which every MySQL runs and every MariaDB skips',
      sql: 'SELECT /*!50700 ::c */ $$ ? $$',
      values: { c: 'C' },
      error: skippedPlaceholderAt(17, 26, 'MariaDB'),
    },
    {
      name: 'a name inside a /*!50702 comment, which MySQL 5.7 may skip, before dollar-quoted text in a /*!50700 comment, which every MySQL runs',
      sql: 'SELECT /*!50702 :b */ 1 /*!50700 , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(16, 39, 'MySQL'),
    },
    {
      name: 'a name inside a /*!080101 comment before a space, which MySQL 8.1.0 skips, before dollar-quoted text that older versions read as SQL',
      sql: 'SELECT /*!080101 :b */ 1 /*!50700 , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(17, 40, 'MySQL'),
    },
    {
      name: 'a name inside a /*!100601 comment, which MariaDB 10.6.0 skips, before dollar-quoted text in a /*M! comment',
      sql: 'SELECT /*!100601+:b */ /*M! , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(17, 34, 'MariaDB'),
    },
    {
      name: 'a name inside a /*M!100601 comment, which MariaDB 10.6.0 skips, before dollar-quoted text in a /*M! comment',
      sql: 'SELECT /*M!100601 :b */ /*M! , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(18, 35, 'MariaDB'),
    },
    ...(
      [
        ['a space', ' '],
        ['a tab', '\t'],
        ['the first character outside ASCII', '\u0080'],
        ['a no-break space, which latin1 reads as whitespace', '\u00a0'],
        ['an ideographic space', '\u3000'],
      ] as const
    ).map(([character, text]) => ({
      name: `a name inside a /*!100000 comment before ${character}, which MySQL 8.1 and later may read as version 10.0.0 and older versions read as 1.0.0`,
      sql: `SELECT /*!100000${text}:b */ /*!50700 , $t$ ? $t$ */`,
      values: namedValues,
      error: skippedPlaceholderAt(17, 38, 'MySQL'),
    })),
    ...(
      [
        [
          '/*!50702 , ',
          '/*!50702',
          'MySQL 5.7 may skip and MySQL 8.1 and later run',
          33,
          50,
        ],
        [
          '/*!80100 , ',
          '/*!80100',
          'MySQL before 8.1 skips and MySQL 8.1 and later run',
          33,
          50,
        ],
        [
          '/*!507021+',
          '/*!507021',
          'every MySQL reads as version 5.7.2, which MySQL 5.7 may skip and MySQL 8.1 and later run',
          32,
          49,
        ],
      ] as const
    ).map(([opener, label, reading, position, questionMark]) => ({
      name: `a name inside a ${label} comment, which ${reading}, past a /*/ that ends an optimizer hint, before a ? past a */* with no dollar-quoted text`,
      sql: `SELECT 1 /*+ x /*/ */ ${opener}:b /*! , 2 */* , ?`,
      values: namedValues,
      error: skippedPlaceholderAt(position, questionMark, 'MySQL'),
    })),
    {
      name: 'a name inside a /*!50700 comment, which every MariaDB skips, before dollar-quoted text in a /*!99997 comment, which a MariaDB with Galera runs',
      sql: 'SELECT /*!50700 :a */ /*!99997 , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(16, 37, 'MariaDB'),
    },
    {
      name: 'a name inside a /*!99999 comment, which every MariaDB skips, before dollar-quoted text in a /*M! comment',
      sql: 'SELECT /*!99999+:b */ /*M! , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(16, 33, 'MariaDB'),
    },
    {
      name: 'a name inside a /*!99999 comment, before an optimizer hint that digits open, which holds no version',
      sql: 'SELECT /*!99999 :a */ /*+12345 */ , 1 $t$ , ? AS c',
      values: namedValues,
      error: skippedPlaceholderAt(16, 44, 'MySQL'),
    },
    {
      name: 'a name inside a /*!50700 comment, which every MariaDB skips, before an optimizer hint that digits open, which holds no version',
      sql: 'SELECT /*!50700 :a */ /*+12345 */ , 1 $t$ , ? AS c',
      values: namedValues,
      error: skippedPlaceholderAt(16, 44, 'MariaDB'),
    },
    {
      name: 'a placeholder past a /*!80000 comment that a nested comment keeps open where MySQL skips it, after a ? in dollar-quoted text that a MySQL running it reads',
      sql: 'SELECT ? /*!80000 $$ ? $$ /* */* + ?',
      values: ['A', 'B'],
      error: skippedPlaceholderAt(35, 21, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint, before dollar-quoted text in a /*!80099 comment that a later MySQL 8.0 may run',
      sql: 'SELECT /*+ :b */ 1 /*!80099 , $t$ ? $t$ */',
      values: namedValues,
      error: skippedPlaceholderAt(11, 34, 'MySQL'),
    },
    {
      name: 'a name inside an optimizer hint, after dollar-quoted text in a /*!100000 comment that MySQL 5.7 and 8.0 run as version 1.0.0',
      sql: 'SELECT /*!100000 $t$ ? $t$ */ , /*+ :b */ 1',
      values: namedValues,
      error: skippedPlaceholderAt(36, 21, 'MySQL'),
    },
  ];
  const converted: {
    name: string;
    sql: string;
    values: object;
    expected: PositionalQuery;
  }[] = [
    {
      name: 'a name inside an optimizer hint when no ? is left as written',
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(:ms) */ :id AS id',
      values: { ms: 1000, id: 42 },
      expected: {
        sql: 'SELECT /*+ MAX_EXECUTION_TIME(?) */ ? AS id',
        values: [1000, 42],
      },
    },
    {
      name: 'a placeholder inside an optimizer hint when the ? left as written is in a string',
      sql: "SELECT /*+ MAX_EXECUTION_TIME(?) */ a FROM t WHERE id = ? AND b = 'x?'",
      values: [1000, 1],
      expected: {
        sql: "SELECT /*+ MAX_EXECUTION_TIME(?) */ a FROM t WHERE id = ? AND b = 'x?'",
        values: [1000, 1],
      },
    },
    {
      name: 'a name inside an optimizer hint that never ends, which every server rejects',
      sql: 'SELECT 1 /*+ , :a $a$ , ? , 2 $a$',
      values: { a: 'A' },
      expected: { sql: 'SELECT 1 /*+ , ? $a$ , ? , 2 $a$', values: ['A'] },
    },
    {
      name: 'a name before an optimizer hint, with a ? in a string after it',
      sql: "SELECT :a /*+ x */ '?'",
      values: { a: 1 },
      expected: { sql: "SELECT ? /*+ x */ '?'", values: [1] },
    },
    {
      name: 'a name before an optimizer hint that holds a colon before no name',
      sql: "SELECT :a , 1 /*+ x : y */ , '?'",
      values: { a: 1 },
      expected: { sql: "SELECT ? , 1 /*+ x : y */ , '?'", values: [1] },
    },
    {
      name: 'the placeholders around a /*!99999 comment, since only a MariaDB that runs it, which none does, would read the ? in its /*M! comment',
      sql: "SELECT /*!50000 DISTINCT */ 0 , ? , '' /*!99999 , 1 AS `x` , ? /*M!999999 , ? */*/",
      values: [1, 2, 3],
      expected: {
        sql: "SELECT /*!50000 DISTINCT */ 0 , ? , '' /*!99999 , 1 AS `x` , ? /*M!999999 , ? */*/",
        values: [1, 2],
      },
    },
    {
      name: 'the placeholder inside a /*!50700 comment, since only a MariaDB that runs it, which none does, would read the ? in its /*M! comment',
      sql: 'SELECT /*! DISTINCT */ 0 -- \n /*!50700 , ? /*M!100100 , ? */*/',
      values: [1, 2],
      expected: {
        sql: 'SELECT /*! DISTINCT */ 0 -- \n /*!50700 , ? /*M!100100 , ? */*/',
        values: [1],
      },
    },
    {
      name: 'a name inside a /*!32302 comment, which every MySQL runs, before dollar-quoted text in a /*!80100 comment, which only MySQL 8.1 and later run',
      sql: 'SELECT /*!32302 :b */ AS x /*!80100 , $t$ ? $t$ */',
      values: { b: 'B' },
      expected: {
        sql: 'SELECT /*!32302 ? */ AS x /*!80100 , $t$ ? $t$ */',
        values: ['B'],
      },
    },
    {
      name: 'a name inside an optimizer hint, before dollar-quoted text in a /*!80100 comment, which only MySQL 8.1 and later run',
      sql: 'SELECT /*+ :b */ 1 /*!80100 , $t$ ? $t$ */',
      values: { b: 'B' },
      expected: {
        sql: 'SELECT /*+ ? */ 1 /*!80100 , $t$ ? $t$ */',
        values: ['B'],
      },
    },
    {
      name: 'a name inside a /*!100000 comment that no whitespace follows, which every MySQL reads as version 1.0.0',
      sql: 'SELECT /*!100000+:b */ /*!50700 , $t$ ? $t$ */',
      values: { b: 'B' },
      expected: {
        sql: 'SELECT /*!100000+? */ /*!50700 , $t$ ? $t$ */',
        values: ['B'],
      },
    },
    {
      name: 'a name inside a /*!80000 comment that never ends, which a server that skips it rejects',
      sql: 'SELECT /*!80000 :b $t$ ? $t$',
      values: { b: 'B' },
      expected: { sql: 'SELECT /*!80000 ? $t$ ? $t$', values: ['B'] },
    },
    {
      name: 'the names inside and after a /*!40101 comment, which every MySQL and every MariaDB since 10.6 run, before a ? in dollar-quoted text',
      sql: 'SELECT /*!40101 :a AS a, */ :b AS b , 1 $t$ , ? AS c , 2 $t$',
      values: namedValues,
      expected: {
        sql: 'SELECT /*!40101 ? AS a, */ ? AS b , 1 $t$ , ? AS c , 2 $t$',
        values: ['A', 'B'],
      },
    },
    ...(
      [
        ['/*!50699 ', 'every MariaDB since 10.6 runs'],
        [
          '/*!100600+',
          'every MariaDB since 10.6 runs and every MySQL reads as version 1.0.60',
        ],
        [
          '/*!100000+',
          'every MariaDB since 10.6 runs and every MySQL reads as version 1.0.0',
        ],
        ['/*M!50700 ', 'every MariaDB runs'],
        ['/*M!100600 ', 'every MariaDB since 10.6 runs'],
      ] as const
    ).map(([opener, reading]) => ({
      name: `a name inside a ${opener.trim()} comment, which ${reading}, before dollar-quoted text in a /*M! comment`,
      sql: `SELECT ${opener}:b */ /*M! , $t$ ? $t$ */`,
      values: namedValues,
      expected: {
        sql: `SELECT ${opener}? */ /*M! , $t$ ? $t$ */`,
        values: ['B'],
      },
    })),
    ...(
      [
        ['/*!50701 ', 'every MySQL runs, since the first MySQL 5.7 is 5.7.1'],
        [
          '/*!080100 ',
          'MySQL 8.1 and later run and older versions read as version 0.80.10',
        ],
      ] as const
    ).map(([opener, reading]) => ({
      name: `a name inside a ${opener.trim()} comment, which ${reading}, before dollar-quoted text in a /*!50700 comment`,
      sql: `SELECT ${opener}:b */ 1 /*!50700 , $t$ ? $t$ */`,
      values: namedValues,
      expected: {
        sql: `SELECT ${opener}? */ 1 /*!50700 , $t$ ? $t$ */`,
        values: ['B'],
      },
    })),
    {
      name: 'a placeholder inside a /*!050701 comment before a space, which MySQL 8.1 and later run and older versions read as version 0.50.70, before a ? in dollar-quoted text inside it',
      sql: 'SELECT 1 /*!050701  , ? , $t$ ? $t$ */',
      values: ['A'],
      expected: {
        sql: 'SELECT 1 /*!050701  , ? , $t$ ? $t$ */',
        values: ['A'],
      },
    },
    {
      name: 'a placeholder that a $ follows, after a ? in dollar-quoted text, since every server that reads that placeholder rejects the query instead of skipping it',
      sql: 'SELECT /*!40101 ? */ , $t$ ? $t$ , ?$t$',
      values: ['A', 'B'],
      expected: {
        sql: 'SELECT /*!40101 ? */ , $t$ ? $t$ , ?$t$',
        values: ['A', 'B'],
      },
    },
    {
      name: 'a placeholder right after the end of a /*!80000 comment that holds a ? in a string, before a ? in dollar-quoted text',
      sql: "SELECT ? , /*!80000 '?' */? , $t$ ? $t$",
      values: ['A', 'B'],
      expected: {
        sql: "SELECT ? , /*!80000 '?' */? , $t$ ? $t$",
        values: ['A', 'B'],
      },
    },
    {
      name: 'a placeholder inside a /*!99999 comment before dollar-quoted text that never closes, which MySQL 8.1 and later reject',
      sql: 'SELECT 1 /*!99999 ? $$ /* */ ? + ?',
      values: ['A', 'B'],
      expected: { sql: 'SELECT 1 /*!99999 ? $$ /* */ ? + ?', values: ['A'] },
    },
    {
      name: 'a placeholder inside a /*!80000 comment before a $ that MySQL before 8.1 reads as part of a name',
      sql: 'SELECT /*!80000 ? $a$ $a$ */ $a$*/* ? $$',
      values: ['A'],
      expected: {
        sql: 'SELECT /*!80000 ? $a$ $a$ */ $a$*/* ? $$',
        values: ['A'],
      },
    },
    {
      name: 'a name inside a /*!50000 comment that */* ends, before a $ that MySQL 8.1 and later read as part of a name after a number',
      sql: "SELECT /*!50000 :a */* 2 , 1.$t$ x $t$ , '?'",
      values: { a: 1 },
      expected: {
        sql: "SELECT /*!50000 ? */* 2 , 1.$t$ x $t$ , '?'",
        values: [1],
      },
    },
  ];

  for (const { name, sql, values, sqlMode, error } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(() => toPositional(sql, values, { sqlMode }), error);
    });

  for (const { name, sql, values, expected } of converted)
    it(`should convert ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, expected);
    });

  it('should keep the error of a placeholder inside a /*M! comment that */* ends inside a /*!99997 comment, which a MariaDB with Galera runs', () => {
    assert.throws(
      () =>
        toPositional(
          "SELECT /*!50000 DISTINCT */ 0 , ? , '' /*!99997 , 1 AS `x` , ? /*M!999999 , ? */*/",
          [1, 2, 3]
        ),
      placeholderInPlainMariaDbCommentAt(76, 63)
    );
  });

  it('should keep the error of a */ in a string inside an executable comment after the placeholder that a server skips', () => {
    assert.throws(
      () =>
        toPositional(
          "SELECT 1 /*+ , :a */ $a$ , ? , 2 $a$ , /*!40101 '*/' */ :id",
          { a: 'A', id: 1 }
        ),
      hiddenCommentDelimiterAt('*/', 49)
    );
  });

  it('should keep the error of missing values', () => {
    assert.throws(
      () => toPositional('SELECT 1 /*+ , :a */ $a$ , ? , 2 $a$'),
      missingValuesAt(15, 'undefined')
    );
  });
});
