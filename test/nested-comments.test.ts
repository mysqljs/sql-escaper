import type { SqlMode, SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { raw, toPositional } from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { commentDelimiterAt } from './__utils__/commentDelimiterAt.ts';
import { divergentCommentEndAt } from './__utils__/divergentCommentEndAt.ts';
import { format } from './__utils__/format.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';
import { joinedCommentAt } from './__utils__/joinedCommentAt.ts';
import { overlappingCommentStartAt } from './__utils__/overlappingCommentStartAt.ts';

const breakout = '*/, 2 AS injected /*';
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
      name: 'a string inside a comment nested in another one',
      sql: 'SELECT 1 /*!99999 /*!2 x */ , ? */',
      values: [breakout],
      position: 25,
    },
    {
      name: 'a value after a nested executable comment',
      sql: 'SELECT 1 /*!99999 /*!2 x */ , ? */, ?',
      values: ['x', 'y'],
      position: 25,
    },
    {
      name: 'a value after a /* string inside a comment nested in a versioned one',
      sql: "SELECT 1 /*!99999 /*!2 '/*' x */ , ? */, ?",
      values: ['x', 'y'],
      position: 30,
    },
    {
      name: 'raw text that starts with * after a MariaDB executable comment that holds a plain comment, since MySQL ends it at the first */',
      sql: 'SELECT /*M! /* c */ DISTINCT */? FROM t',
      values: [raw('*')],
      position: 17,
    },
    {
      name: 'raw text that starts with * after an executable comment that holds a MariaDB one, since MariaDB ends it at the first */',
      sql: 'SELECT /*!40101 /*M! a */ DISTINCT */? FROM t',
      values: [raw('*')],
      position: 23,
    },
    {
      name: 'raw text that starts with * after an executable comment that holds a MariaDB one */* ends, since MariaDB ends it at that */',
      sql: 'SELECT /*!40101 /*M! a */* DISTINCT */? FROM t',
      values: [raw('*')],
      position: 23,
    },
    {
      name: 'a string after nested reversed comments, which lands outside the comments on one server and inside them on another',
      sql: 'SELECT /*!!40101 1 /*!!40101 2 */ 3 */, ?',
      values: ['x'],
      position: 31,
    },
    {
      name: 'a value after a reversed comment nested in a running one, which MySQL runs and MariaDB 13.0 skips',
      sql: 'SELECT /*! /*!!50000 1 */ 2 */, ?',
      values: ['x'],
      position: 23,
    },
    {
      name: 'a value after a reversed comment nested in a MariaDB executable comment',
      sql: 'SELECT /*M! /*!!50000 1 */ 2 */, ?',
      values: ['x'],
      position: 24,
    },
    {
      name: 'a value after a comment nested in a skipped reversed one, whose */ also ends the outer comment on a server that runs it',
      sql: 'SELECT 3+/*!!99999 /*! x */ 5+ */?*2 WHERE id = ?',
      values: [[], 'a'],
      position: 25,
    },
    {
      name: 'a value after an executable comment nested in a reversed one',
      sql: 'SELECT 1 /*!!99999 /*!2 x */ , ? */, ?',
      values: ['x', 'y'],
      position: 26,
    },
    {
      name: 'a value after a plain comment in a versioned comment nested in a running one, which a server that skips the versioned comment nests one level deeper',
      sql: 'SELECT /*! /*!50700 /* c */ 1 */, ?',
      values: ['x'],
      position: 30,
    },
    {
      name: 'a value after a versioned comment that */* opens where a MariaDB executable comment holding a plain one ends, since MySQL ended it at the first */',
      sql: 'SELECT 1 /*M! /* c */*/*!50700 "*/ ?',
      values: ['x'],
      position: 19,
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
        () => format(sql, values, { unsafe: { expandObjects: true }, sqlMode }),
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

  it('should still reject a */ in a string after the first */ of a MariaDB executable comment that holds another one', () => {
    assert.throws(
      () => format("SELECT 1 /*M! /*! 2 */ '*/' */, ?", ['x']),
      hiddenCommentDelimiterAt('*/', 24)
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

  it('should reject a /* in a string after the nested level of a skipped reversed comment ends, which opens another level', () => {
    assert.throws(
      () => format("SELECT 1 /*!!99999 /*! /**/ '/*', ? */", ['x']),
      hiddenCommentDelimiterAt('/*', 29)
    );
  });
});

describe('Nested comments: an optimizer hint ends at its first */', () => {
  const bound = [
    {
      name: 'a value after a nested executable comment ends the hint',
      sql: 'SELECT 1 /*+ /*!2 x */ + ?',
      values: ['*/'],
      expected: "SELECT 1 /*+ /*!2 x */ + '*/'",
    },
    {
      name: 'a value after a nested plain comment ends the hint',
      sql: 'SELECT 1 /*+ /* x */ + ?',
      values: ['*/'],
      expected: "SELECT 1 /*+ /* x */ + '*/'",
    },
    {
      name: 'a value after the first */ of a hint that follows SELECT',
      sql: 'SELECT /*+ BKA(users) /* x */ ?',
      values: ['*/'],
      expected: "SELECT /*+ BKA(users) /* x */ '*/'",
    },
    {
      name: 'a string that holds */ after the hint ends',
      sql: "SELECT /*+ /* x */ '*/', ?",
      values: ['x'],
      expected: "SELECT /*+ /* x */ '*/', 'x'",
    },
    {
      name: 'a value right after /*! inside the hint, which no server reads as a version',
      sql: 'SELECT 1 /*+ BKA(t) /*!? */',
      values: [5],
      expected: 'SELECT 1 /*+ BKA(t) /*!5 */',
    },
    {
      name: 'a value right after /*! inside a hint that an executable comment holds, which no server reads as a version',
      sql: 'SELECT /*!40101 /*+ /*!? */ 1 */',
      values: [5],
      expected: 'SELECT /*!40101 /*+ /*!5 */ 1 */',
    },
    {
      name: 'a value after a plain comment that ends the hint right before *',
      sql: 'SELECT 2 /*+ /* x */* ?',
      values: [3],
      expected: 'SELECT 2 /*+ /* x */* 3',
    },
  ];
  const rejected = [
    {
      name: 'a value inside the hint before a nested comment',
      sql: 'SELECT /*+ ? /* x */ 1',
      values: [breakout],
      position: 11,
    },
    {
      name: 'a value inside a nested executable comment, which the hint still holds',
      sql: 'SELECT /*+ /*!99999 ? */ 1',
      values: [breakout],
      position: 20,
    },
    {
      name: 'a value after the hint ends, still inside the executable comment that holds it',
      sql: 'SELECT 1 /*!40101 /*+ /* x */ , ? */',
      values: [breakout],
      position: 32,
    },
  ];

  for (const { name, sql, values, expected } of bound)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });

  for (const { name, sql, values, position } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(() => format(sql, values), commentDelimiterAt(position));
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
  ];
  const rejectedInToPositional = [
    {
      name: 'a MariaDB executable comment, which MySQL ends there and MariaDB nests',
      sql: 'SELECT /*M! a /*/ :b */ 1',
      position: 14,
    },
    {
      name: 'a MariaDB executable comment, with names on both sides of the comment MariaDB nests',
      sql: "SELECT 0 /*M! /*/ , :a , 'b' */ , :b */",
      position: 14,
    },
    {
      name: 'a MariaDB executable comment inside one that every server runs',
      sql: 'SELECT 0 /*! /*M! /*/ , :a */ , :b */',
      position: 18,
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

  for (const { name, sql, position } of rejectedInToPositional)
    it(`should reject in toPositional the names after /*/ in ${name}`, () => {
      assert.throws(
        () => toPositional(sql, { a: 1, b: 2 }),
        overlappingCommentStartAt(position)
      );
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

describe('Nested comments: a server that ends a comment at a /*/ right before * reads that * as SQL', () => {
  const noBackslashEscapes: SqlMode = { noBackslashEscapes: true };
  const rejected: {
    name: string;
    sql: string;
    values: SqlValue[];
    sqlMode?: SqlMode;
    error: { name: string; message: string };
  }[] = [
    {
      name: 'values left over for the placeholders that MySQL reads after a MariaDB comment that MariaDB nests, when one comes before the /*/*',
      sql: 'SELECT 0/*M!100100 , ?/*/* 2 , ? , ? -- */ */',
      values: [1, 2, 3],
      error: overlappingCommentStartAt(22),
    },
    {
      name: 'values left over for the names that MySQL reads after a MariaDB comment that MariaDB nests',
      sql: 'SELECT 0/*M!100100  , ??/*/* , ?? , ?',
      values: ['a', 'b', 1],
      error: overlappingCommentStartAt(24),
    },
    {
      name: 'a value left over for the placeholder that every server reads after an optimizer hint',
      sql: 'SELECT 0/*+ a , ?/*/* 2 , ? -- */ */',
      values: [1, 2],
      error: overlappingCommentStartAt(17),
    },
    {
      name: 'a placeholder that a server reading backslash escapes reads after the string past the /*/* that ends an optimizer hint',
      sql: "SELECT 0 /*+ a /*/* 2 , 'x\\' ' , ?",
      values: [1],
      sqlMode: noBackslashEscapes,
      error: ambiguousQuoteAt(27),
    },
    {
      name: 'a value left over for the placeholder that every server reads right after the * past the /*/ that ends an optimizer hint',
      sql: 'SELECT 0 /*+ a /*/*? -- */',
      values: [1],
      error: overlappingCommentStartAt(15),
    },
    {
      name: 'a value left over for the placeholder that every server reads after an optimizer hint, at the first */ that servers read otherwise, in an identifier inside an executable comment before it',
      sql: 'SELECT 0 /*!50700 `*/` */ /*+ a /*/* 2 , ? -- */ */',
      values: [1],
      error: hiddenCommentDelimiterAt('*/', 19),
    },
    {
      name: 'a quote after a backslash that a server which ends the optimizer hint at the /*/ right before */ reads as SQL, before a placeholder',
      sql: "SELECT 0 /*+ a /*/*/ */* 'x\\' ' , ?",
      values: [1],
      sqlMode: noBackslashEscapes,
      error: ambiguousQuoteAt(28),
    },
  ];
  const rejectedInToPositional: {
    name: string;
    sql: string;
    values: object;
    sqlMode?: SqlMode;
    position: number;
  }[] = [
    {
      name: 'a name that every server reads in a line comment, while it reads the placeholder before it after the optimizer hint',
      sql: 'SELECT 0/*+ a /*/* 2 , ? -- */ */ , :b',
      values: { 0: 'Q', b: 'B' },
      position: 14,
    },
    {
      name: 'the placeholders that every server reads after an optimizer hint, with one inside the hint',
      sql: 'SELECT 0 /*+ , ?/*/* 2 , ? , ?',
      values: [1, 2, 3],
      position: 16,
    },
    {
      name: 'a placeholder that every server reads after an optimizer hint, with none converted',
      sql: 'SELECT 0 /*+ a /*/* 2 , ?',
      values: [1],
      position: 15,
    },
    {
      name: 'a placeholder that a server reading backslash escapes reads after the optimizer hint that a string before it ends in the declared mode',
      sql: "SELECT 'x\\' ' /*+ a /*/* 2 , ?",
      values: [1],
      sqlMode: noBackslashEscapes,
      position: 20,
    },
    {
      name: 'a name that every server reads right after the * past the /*/ that ends an optimizer hint',
      sql: 'SELECT 0 /*+ a /*/*:b -- */',
      values: { b: 1 },
      position: 15,
    },
    {
      name: 'a placeholder that a server reading backslash escapes reads after the optimizer hint that a string before it ends in the declared mode, with a placeholder converted before the string',
      sql: "SELECT ? , 'x\\' ' /*+ a /*/* 2 , ?",
      values: [1, 2],
      sqlMode: noBackslashEscapes,
      position: 24,
    },
  ];

  for (const { name, sql, values, sqlMode, error } of rejected)
    it(`should reject ${name}`, () => {
      assert.throws(() => format(sql, values, { sqlMode }), error);
    });

  for (const { name, sql, values, sqlMode, position } of rejectedInToPositional)
    it(`should reject in toPositional ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, { sqlMode }),
        overlappingCommentStartAt(position)
      );
    });

  it('should reject in toPositional a placeholder after the string that a server reading backslash escapes reads past the /*/* that ends an optimizer hint', () => {
    assert.throws(
      () =>
        toPositional("SELECT 0 /*+ a /*/* 2 , 'x\\' ' , ?", [1], {
          sqlMode: noBackslashEscapes,
        }),
      ambiguousQuoteAt(27)
    );
  });

  it('should write the values when none is left over for a placeholder after the /*/*', () => {
    const actual = format('SELECT 0/*M!100100 , ?/*/* 2 , ? , ? -- */ */', [1]);

    assert.strictEqual(actual, 'SELECT 0/*M!100100 , 1/*/* 2 , ? , ? -- */ */');
  });

  it('should write a value under noBackslashEscapes when the quote after a backslash sits in a comment that no server ends early', () => {
    const actual = format("SELECT /*! 1 */ /* \\' */ , ?", [1], {
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(actual, "SELECT /*! 1 */ /* \\' */ , 1");
  });

  it('should write a value left over when the placeholder written before the optimizer hint is the only one that a server reads, with a ? in a string past the /*/*', () => {
    const actual = format("SELECT ? , 0 /*+ a /*/* 2 , '?' -- */ */", [1, 2]);

    assert.strictEqual(actual, "SELECT 1 , 0 /*+ a /*/* 2 , '?' -- */ */");
  });

  it('should write a value left over when a quote rather than * follows the first /*/, since every server reads the placeholder after it in a string, even with a /*/* later', () => {
    const actual = format(
      "SELECT ? /*+ a /*/' , ? ' , 2 /*+ b /*/* 3 -- */ */",
      [1, 2]
    );

    assert.strictEqual(
      actual,
      "SELECT 1 /*+ a /*/' , ? ' , 2 /*+ b /*/* 3 -- */ */"
    );
  });

  it('should write a value left over for the placeholder right after the * of a later /*/* when the first */* or /*/ is a */* that ends an optimizer hint', () => {
    const actual = format('SELECT 0 /*+ a */* 2 */ /*+ b /*/*? -- */', [1]);

    assert.strictEqual(actual, 'SELECT 0 /*+ a */* 2 */ /*+ b /*/*? -- */');
  });

  it('should write a query whose value formats a query that leaves a value over past a /*/ right before *', () => {
    const value = {
      toString: () => format('SELECT ? /*+ a /*/* 2 */', [1, 2]),
    };
    const actual = format('SELECT ? , ? /*+ a /*/* 2 */', [value, 2]);

    assert.strictEqual(
      actual,
      "SELECT 'SELECT 1 /*+ a /*/* 2 */' , 2 /*+ a /*/* 2 */"
    );
  });

  it('should write a query whose values array formats a query that leaves a value over past a /*/ right before *, as it reads a value', () => {
    const values: SqlValue[] = [undefined, 2];

    Object.defineProperty(values, 0, {
      get: () => {
        format('SELECT ? /*+ a /*/* 2 */', [1, 2]);

        return 1;
      },
    });

    const actual = format('SELECT ? , ? /*+ a /*/* 2 */', values);

    assert.strictEqual(actual, 'SELECT 1 , 2 /*+ a /*/* 2 */');
  });

  it('should write a query whose value catches the refusal of a query that it formats with a value left over past a /*/ right before *', () => {
    const value = {
      toString: () => {
        try {
          return format('SELECT 0 /*+ a /*/*? -- */', [1]);
        } catch {
          return 'refused';
        }
      },
    };
    const actual = format('SELECT ? , ? /*+ a /*/* 2 */', [value, 2]);

    assert.strictEqual(actual, "SELECT 'refused' , 2 /*+ a /*/* 2 */");
  });

  it('should convert a name that every server reads after the * past a /*/ that ends an optimizer hint holding a MariaDB comment', () => {
    const actual = toPositional('SELECT 2 /*+ /*M! a /*/* 3 , :a -- */', {
      a: 1,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT 2 /*+ /*M! a /*/* 3 , ? -- */',
      values: [1],
    });
  });

  it('should convert only the name after a plain comment that a */* opens right after an executable comment, as every server reads it', () => {
    const actual = toPositional('SELECT 2 /*! * 3 */*/* , :b */ 4 , :a', {
      a: 1,
      b: 2,
    });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT 2 /*! * 3 */*/* , :b */ 4 , ?',
      values: [1],
    });
  });

  it('should convert a name after a */* that ends an executable comment right before a plain comment, whose / opens no /*/', () => {
    const actual = toPositional('SELECT 2 /*! * 3 */*/* c */ 4 , :a', { a: 1 });

    assert.deepStrictEqual(actual, {
      sql: 'SELECT 2 /*! * 3 */*/* c */ 4 , ?',
      values: [1],
    });
  });
});
