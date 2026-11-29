import type { SqlMode, SqlValue } from '../src/index.ts';
import type { CommentDelimiter } from './__utils__/hiddenCommentDelimiterAt.ts';
import { assert, describe, it } from 'poku';
import { expand, format, raw, toPositional } from '../src/index.ts';
import { commentDelimiterAt } from './__utils__/commentDelimiterAt.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';

const breakout = '*/, 2 AS injected /*';
const noBackslashEscapes: SqlMode = { noBackslashEscapes: true };

describe('Executable comments: a value that would end or nest the comment is rejected', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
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
      values: [expand({ name: breakout })],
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
      name: 'a string inside a comment nested in another one',
      sql: 'SELECT 1 /*!99999 /*!2 x */ , ? */',
      values: [breakout],
      position: 30,
    },
    {
      name: 'a second value after a safe first one',
      sql: 'SELECT 1 /*!99999 , ?, ? */',
      values: ['x', breakout],
      position: 23,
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

  for (const { name, sql, values, sqlMode, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values, false, 'local', sqlMode),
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
      name: 'a placeholder after the comment under noBackslashEscapes',
      sql: 'SELECT 1 /*!99999 , ? */, ?',
      values: ['x', 'a*/'],
      sqlMode: noBackslashEscapes,
      expected: "SELECT 1 /*!99999 , 'x' */, 'a*/'",
    },
    {
      name: 'only the placeholder after a MariaDB executable comment, which stays a plain comment',
      sql: 'SELECT 1 /*M! , ? */, ?',
      values: [breakout],
      expected: "SELECT 1 /*M! , ? */, '*/, 2 AS injected /*'",
    },
  ];

  for (const { name, sql, values, sqlMode, expected } of cases)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values, false, 'local', sqlMode);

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
        () => format(sql, ['x'], false, 'local', sqlMode),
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
      name: 'a nested executable comment that both readings close at the same place',
      sql: 'SELECT 1 /*!99999 /*!2 x */ , ? */, ?',
      values: ['x', 'y'],
      expected: "SELECT 1 /*!99999 /*!2 x */ , 'x' */, 'y'",
    },
    {
      name: 'a /* string inside a comment nested in a versioned one',
      sql: "SELECT 1 /*!99999 /*!2 '/*' x */ , ? */, ?",
      values: ['x', 'y'],
      expected: "SELECT 1 /*!99999 /*!2 '/*' x */ , 'x' */, 'y'",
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

describe('Executable comments: toPositional writes no value, so it rejects none', () => {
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
