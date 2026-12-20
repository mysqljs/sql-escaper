import type { EscapeOptions, SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { toPositional } from '../src/index.ts';
import { dollarQuotedCommentDelimiterAt } from './__utils__/dollarQuotedCommentDelimiterAt.ts';
import { format } from './__utils__/format.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';
import { missingValuesAt } from './__utils__/missingValuesAt.ts';
import { overlappingCommentStartAt } from './__utils__/overlappingCommentStartAt.ts';
import { placeholderAfterDollarQuotedTextAt } from './__utils__/placeholderAfterDollarQuotedTextAt.ts';
import { placeholderAfterDollarSignAt } from './__utils__/placeholderAfterDollarSignAt.ts';
import { placeholderInDollarQuotedTextAt } from './__utils__/placeholderInDollarQuotedTextAt.ts';
import { placeholderInPlainMariaDbCommentAt } from './__utils__/placeholderInPlainMariaDbCommentAt.ts';
import { placeholderNextToDollarSignAt } from './__utils__/placeholderNextToDollarSignAt.ts';

type Rejection = {
  name: string;
  sql: string;
  values: SqlValue[];
  options?: EscapeOptions;
  position: number;
  start: number;
};

describe('Dollar-quoted text: a placeholder inside it takes no value', () => {
  const routineBody =
    'CREATE FUNCTION area(side INT) RETURNS INT DETERMINISTIC LANGUAGE JAVASCRIPT AS $$ return side * ? $$';
  const answerBody =
    'CREATE FUNCTION answer() RETURNS INT DETERMINISTIC LANGUAGE JAVASCRIPT AS $$ return ? $$';
  const cases: Rejection[] = [
    {
      name: 'a routine body',
      sql: answerBody,
      values: [41],
      position: 84,
      start: 74,
    },
    {
      name: 'a routine body, with a string that holds its tag',
      sql: answerBody,
      values: ['a $$ b'],
      position: 84,
      start: 74,
    },
    {
      name: 'a routine body with a tag',
      sql: 'CREATE FUNCTION area(side INT) RETURNS INT DETERMINISTIC LANGUAGE JAVASCRIPT AS $js$ return side * ? $js$',
      values: [2],
      position: 99,
      start: 80,
    },
    {
      name: 'an identifier placeholder',
      sql: 'SELECT $$ ?? $$',
      values: ['a'],
      position: 10,
      start: 7,
    },
    {
      name: 'text that never closes, which runs to the end of the query',
      sql: 'SELECT $t$ FROM t WHERE id = ?',
      values: [1],
      position: 29,
      start: 7,
    },
    {
      name: 'text whose closing tag differs in letter case',
      sql: 'SELECT $T$ x $t$, ?',
      values: [1],
      position: 18,
      start: 7,
    },
    {
      name: 'text whose closing tag starts at the $ that breaks a partial match',
      sql: 'SELECT $t$ x$$t$, ?',
      values: [1],
      position: 18,
      start: 7,
    },
    {
      name: 'text that opens right where other text closes',
      sql: 'SELECT $a$ x $a$$b$ ? $b$',
      values: [1],
      position: 20,
      start: 16,
    },
    {
      name: 'text after other text that holds nothing other servers read differently',
      sql: 'SELECT $$ x $$, ?, $$ ? $$',
      values: [1, 2],
      position: 22,
      start: 19,
    },
    {
      name: 'text after a string that holds a tag',
      sql: "SELECT '$t$', $$ ? $$",
      values: [1],
      position: 17,
      start: 14,
    },
    {
      name: 'text after a name that holds a tag',
      sql: 'SELECT x$t$, $$ ? $$',
      values: [1],
      position: 16,
      start: 13,
    },
    {
      name: 'text after three question marks, which take no value',
      sql: 'SELECT ???, $$ ? $$',
      values: [1],
      position: 15,
      start: 12,
    },
    {
      name: 'text inside an executable comment',
      sql: 'SELECT /*! $$ ? $$ */ 1',
      values: [1],
      position: 14,
      start: 11,
    },
    {
      name: 'a routine body under noBackslashEscapes',
      sql: routineBody,
      values: [2],
      options: { sqlMode: { noBackslashEscapes: true } },
      position: 97,
      start: 80,
    },
  ];

  for (const { name, sql, values, options, position, start } of cases)
    it(`should reject a value for ${name}`, () => {
      assert.throws(
        () => format(sql, values, options),
        placeholderInDollarQuotedTextAt(position, start)
      );
    });
});

describe('Dollar-quoted text: a placeholder after text that other servers read as a string, an identifier, or a comment takes no value', () => {
  const cases: Rejection[] = [
    {
      name: 'a single quote',
      sql: "SELECT $$ 'a' $$, ?",
      values: [1],
      position: 18,
      start: 7,
    },
    {
      name: 'a double quote',
      sql: 'SELECT $$ "a" $$, ?',
      values: [1],
      position: 18,
      start: 7,
    },
    {
      name: 'a double quote under ansiQuotes',
      sql: 'SELECT $$ "a" $$, ?',
      values: [1],
      options: { sqlMode: { ansiQuotes: true } },
      position: 18,
      start: 7,
    },
    {
      name: 'a backtick',
      sql: 'SELECT $$ `a` $$, ?',
      values: [1],
      position: 18,
      start: 7,
    },
    {
      name: 'a hash comment',
      sql: 'SELECT $$ # a $$\n, ?',
      values: [1],
      position: 19,
      start: 7,
    },
    {
      name: 'a double-dash comment',
      sql: 'SELECT $$ -- a $$\n, ?',
      values: [1],
      position: 20,
      start: 7,
    },
    {
      name: 'a block comment',
      sql: 'SELECT $$ /* a */ $$, ?',
      values: [1],
      position: 22,
      start: 7,
    },
    {
      name: 'the end of the executable comment around it',
      sql: 'SELECT /*! 1, $$ */ $$ */, ?',
      values: [1],
      position: 27,
      start: 14,
    },
  ];

  for (const { name, sql, values, options, position, start } of cases)
    it(`should reject a value after text that holds ${name}`, () => {
      assert.throws(
        () => format(sql, values, options),
        placeholderAfterDollarQuotedTextAt(position, start)
      );
    });
});

describe('Dollar-quoted text: a placeholder after a $ that servers may read as a name or as text takes no value', () => {
  const cases: Omit<Rejection, 'values'>[] = [
    {
      name: 'a $ after a decimal number',
      sql: 'SELECT 1.5$t$ x $t$, ?',
      position: 21,
      start: 10,
    },
    {
      name: 'a $ after a dot',
      sql: 'SELECT t.$t$ FROM t WHERE id = ?',
      position: 31,
      start: 9,
    },
    {
      name: 'a $ after a digit',
      sql: 'SELECT c1$t$ FROM t WHERE id = ?',
      position: 31,
      start: 9,
    },
    {
      name: 'a $ after a character outside ASCII',
      sql: 'SELECT é$t$ FROM t WHERE id = ?',
      position: 30,
      start: 8,
    },
    {
      name: 'a tag that holds a character outside ASCII',
      sql: 'SELECT $é$ x $é$, ?',
      position: 18,
      start: 7,
    },
  ];

  for (const { name, sql, position, start } of cases)
    it(`should reject a value after ${name}`, () => {
      assert.throws(
        () => format(sql, [1]),
        placeholderAfterDollarSignAt(position, start)
      );
    });
});

describe('Dollar-quoted text: a value next to a $ could decide where text starts, so it is rejected', () => {
  const cases: { name: string; sql: string; position: number }[] = [
    { name: 'right before a tag', sql: 'SELECT ?$t$ x $t$', position: 7 },
    { name: 'right after a $', sql: 'SELECT $? FROM t', position: 8 },
    {
      name: 'after a name that starts with $',
      sql: 'SELECT $t? FROM t',
      position: 9,
    },
    {
      name: 'before a name that holds $',
      sql: 'SELECT ?t$ FROM t',
      position: 7,
    },
    {
      name: 'right after a $ inside a name',
      sql: 'SELECT price$? FROM t',
      position: 13,
    },
    {
      name: 'right before a $ that starts a name',
      sql: 'SELECT ?$t FROM t',
      position: 7,
    },
    {
      name: 'after a name that starts right where dollar-quoted text closes',
      sql: 'SELECT $a$ x $a$$b? FROM t',
      position: 18,
    },
    {
      name: 'right before a dot right before a tag',
      sql: 'SELECT ?.$t$ x $t$',
      position: 7,
    },
    {
      name: 'before a number that ends in a dot right before a tag',
      sql: 'SELECT ?1.$t$ x $t$',
      position: 7,
    },
    {
      name: 'right before a dot right before a $ that starts a name',
      sql: 'SELECT ?.$t FROM t',
      position: 7,
    },
  ];

  for (const { name, sql, position } of cases)
    it(`should reject a value ${name}`, () => {
      assert.throws(
        () => format(sql, [1]),
        placeholderNextToDollarSignAt(position)
      );
    });
});

describe('Dollar-quoted text: a value goes where every server reads SQL', () => {
  it('should write a value before a routine body, but not one inside it', () => {
    const sql =
      'CREATE FUNCTION area(side INT) RETURNS INT DETERMINISTIC LANGUAGE JAVASCRIPT COMMENT ? AS $$ return side * ? $$';
    const actual = format(sql, ['doubles the side']);

    assert.strictEqual(
      actual,
      "CREATE FUNCTION area(side INT) RETURNS INT DETERMINISTIC LANGUAGE JAVASCRIPT COMMENT 'doubles the side' AS $$ return side * ? $$"
    );
    assert.throws(
      () => format(sql, ['doubles the side', 2]),
      placeholderInDollarQuotedTextAt(107, 90)
    );
  });

  it('should write a value after text that holds no quote, backtick, or comment marker, but not after one that holds a quote', () => {
    const actual = format('SELECT $$ x $$, ?', [1]);

    assert.strictEqual(actual, 'SELECT $$ x $$, 1');
    assert.throws(
      () => format("SELECT $$ 'x' $$, ?", [1]),
      placeholderAfterDollarQuotedTextAt(18, 7)
    );
  });

  it('should read $$ inside a string as the string, and outside it as the start of text', () => {
    const actual = format("SELECT '$$', ?", [1]);

    assert.strictEqual(actual, "SELECT '$$', 1");
    assert.throws(
      () => format('SELECT $$, ?', [1]),
      placeholderInDollarQuotedTextAt(11, 7)
    );
  });

  it('should read a $ after a letter as part of a name, and after an operator as the start of text', () => {
    const actual = format('SELECT x$t$ FROM t WHERE id = ?', [1]);

    assert.strictEqual(actual, 'SELECT x$t$ FROM t WHERE id = 1');
    assert.throws(
      () => format('SELECT -$t$ FROM t WHERE id = ?', [1]),
      placeholderInDollarQuotedTextAt(30, 8)
    );
  });

  it('should write a value apart from a name that holds a $, but not one next to it', () => {
    const actual = format('SELECT price$usd FROM t WHERE id = ?', [1]);

    assert.strictEqual(actual, 'SELECT price$usd FROM t WHERE id = 1');
    assert.throws(
      () => format('SELECT price$? FROM t', [1]),
      placeholderNextToDollarSignAt(13)
    );
  });

  it('should write the values before text with one left over, but not a value after text that holds a quote', () => {
    const actual = format('SELECT ?, $$ x $$', [1, 2]);

    assert.strictEqual(actual, 'SELECT 1, $$ x $$');
    assert.throws(
      () => format("SELECT ?, $$ 'x' $$, ?", [1, 2, 3]),
      placeholderAfterDollarQuotedTextAt(21, 10)
    );
  });

  it('should reject a value inside text only when the values reach it', () => {
    const actual = format('SELECT ?, $$ ? $$', [1]);

    assert.strictEqual(actual, 'SELECT 1, $$ ? $$');
    assert.throws(
      () => format('SELECT ?, $$ ? $$', [1, 2]),
      placeholderInDollarQuotedTextAt(13, 10)
    );
  });
});

describe('Dollar-quoted text: toPositional rejects a placeholder after text or a $ that servers read differently', () => {
  const values = { 0: 'first', a: 'a', b: 'b', c: 'c', id: 1 };
  const afterText: Omit<Rejection, 'values'>[] = [
    {
      name: 'a name after text that holds a quote',
      sql: "SELECT $$ 'a' $$, :c",
      position: 18,
      start: 7,
    },
    {
      name: 'a question mark after text that holds a quote',
      sql: "SELECT $$ 'a' $$, ?",
      position: 18,
      start: 7,
    },
    {
      name: 'a name after text that holds a quote, with a question mark inside earlier text',
      sql: "SELECT $t$, ? , $t$, $u$ ' $u$, :a, ' FROM vt",
      position: 32,
      start: 21,
    },
    {
      name: 'a name after text that holds the end of the executable comment around it',
      sql: 'SELECT /*!99999 $$ */ :a $$ */, :b',
      position: 32,
      start: 16,
    },
    {
      name: 'a name that only servers without dollar-quoted text read, past a comment that opens inside the text and ends inside later text',
      sql: 'SELECT 1 $$ /* $$ $$/*/ , :a',
      position: 26,
      start: 9,
    },
  ];
  const afterDollarSign: Omit<Rejection, 'values'>[] = [
    {
      name: 'a name after a $ right after a digit',
      sql: 'SELECT c1$t$ FROM t WHERE id = :id',
      position: 31,
      start: 9,
    },
    {
      name: 'a name inside text that may start after a decimal number',
      sql: 'SELECT 1.5$t$ :a $t$',
      position: 14,
      start: 10,
    },
    {
      name: 'a name after text with a tag outside ASCII, right where other text closes',
      sql: 'SELECT $a$ x $a$$é$ y $é$, :a',
      position: 27,
      start: 16,
    },
  ];

  for (const { name, sql, position, start } of afterText)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        placeholderAfterDollarQuotedTextAt(position, start)
      );
    });

  for (const { name, sql, position, start } of afterDollarSign)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        placeholderAfterDollarSignAt(position, start)
      );
    });

  it('should convert the names before text that holds a quote, but reject one after it', () => {
    const actual = toPositional("SELECT :a, $$ ' $$", values);

    assert.deepStrictEqual(actual, { sql: "SELECT ?, $$ ' $$", values: ['a'] });
    assert.throws(
      () => toPositional("SELECT :a, $$ ' $$, :b", values),
      placeholderAfterDollarQuotedTextAt(20, 11)
    );
  });

  it('should leave a question mark in a string after text that holds a whole string, since every server reads that string alike', () => {
    const actual = toPositional("SELECT $a$ 'x' $a$ , 'y?'", {});

    assert.deepStrictEqual(actual, {
      sql: "SELECT $a$ 'x' $a$ , 'y?'",
      values: [],
    });
  });
});

describe('Dollar-quoted text: toPositional rejects a placeholder after text or a $ that servers read differently, past a */* or /*/ at which a server ends a comment', () => {
  const values = { 0: 'first', 1: 'second', a: 'a', b: 'b' };
  const afterText: Omit<Rejection, 'values'>[] = [
    {
      name: 'a question mark past the /*/ that ends an optimizer hint, after text that holds #',
      sql: 'SELECT 0 /*+ c /*/ * $$ # $$ + ?',
      position: 31,
      start: 21,
    },
    {
      name: 'a name past the */* that ends a skipped versioned comment, after text that holds #',
      sql: 'SELECT 0 /*!80000 + 1 */* $$ # $$ , :a',
      position: 36,
      start: 26,
    },
    {
      name: 'a question mark that a server reads after the */* that ends an optimizer hint, after a quote that ends a string only under noBackslashEscapes and text that holds /*',
      sql: "SELECT 0 /*+ a */* 'x\\'' $$ /* $$ + ?",
      options: { sqlMode: { noBackslashEscapes: true } },
      position: 36,
      start: 25,
    },
  ];
  const afterDollarSign: Omit<Rejection, 'values'>[] = [
    {
      name: 'a question mark past the /*/ that ends an optimizer hint, after a $ right after a dot inside the hint, while the hint holds another',
      sql: 'SELECT 1 /*+ ? t.$a$ /*/ + ?',
      position: 27,
      start: 17,
    },
    {
      name: 'a question mark past the /*/ that ends a MariaDB comment for MySQL, after a $ right after a decimal point inside the comment',
      sql: 'SELECT 0 /*M! ? 1.$a$ /*/ + ?',
      position: 28,
      start: 18,
    },
    {
      name: 'a name right past a /*/ right before *, which a server that ends the hint there reads as SQL, after a $ right after a decimal number inside the hint',
      sql: 'SELECT 1 /*+ 1.5$a$ /*/*, :a',
      position: 26,
      start: 16,
    },
    {
      name: 'a question mark that only a server that ends the hint at a /*/ right before * reads, after a $ right after a decimal point',
      sql: 'SELECT 1 /*+ a /*/* 1.$a$ , ? */',
      position: 28,
      start: 22,
    },
  ];

  for (const { name, sql, options, position, start } of afterText)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, options),
        placeholderAfterDollarQuotedTextAt(position, start)
      );
    });

  for (const { name, sql, position, start } of afterDollarSign)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        placeholderAfterDollarSignAt(position, start)
      );
    });

  it('should reject a name in a /*M! comment that ends right before *, inside text that no scan reads past the /*/ that ends an optimizer hint', () => {
    assert.throws(
      () => toPositional('SELECT 1 /*+ c /*/ * $$ /*M! :a */* $$', values),
      placeholderInPlainMariaDbCommentAt(29, 24)
    );
  });

  for (const { name, sql, position, opener } of [
    {
      name: 'with no placeholder before it',
      sql: 'SELECT /*M! :a */* 1 /*+ c /*/ * $$ # $$ + :b',
      position: 12,
      opener: 7,
    },
    {
      name: 'after a name that it converts',
      sql: 'SELECT :a , /*M! :b */* 1 /*+ c /*/ * $$ # $$ + :c',
      position: 17,
      opener: 12,
    },
  ])
    it(`should keep rejecting first a placeholder in a /*M! comment that ends right before *, before such text and a placeholder after it, ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values),
        placeholderInPlainMariaDbCommentAt(position, opener)
      );
    });

  it('should keep rejecting first a name that only format reads past the /*/ that ends an optimizer hint, although the search past that /*/ stops at a $ before it', () => {
    assert.throws(
      () => toPositional('SELECT 1 /*+ a /*/ 1.$a$ */ , :a', values),
      overlappingCommentStartAt(15)
    );
  });

  it('should reject a missing values argument first, as for any other query with a placeholder', () => {
    assert.throws(
      () => toPositional('SELECT 1 /*+ :a t.$a$ /*/ + :b'),
      missingValuesAt(13, 'undefined')
    );
  });

  for (const { name, sql, expected } of [
    {
      name: 'a query with no placeholder',
      sql: 'SELECT 1 /*+ c /*/ * $$ # $$',
      expected: { sql: 'SELECT 1 /*+ c /*/ * $$ # $$', values: [] },
    },
    {
      name: 'the names before such text',
      sql: 'SELECT :a , 1 /*+ c /*/ * $$ # $$',
      expected: { sql: 'SELECT ? , 1 /*+ c /*/ * $$ # $$', values: ['a'] },
    },
  ])
    it(`should convert ${name} when no placeholder follows such text`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, expected);
    });
});

describe('Dollar-quoted text: toPositional rejects a placeholder that a server reads after a */* or /*/ in text inside a comment it skips', () => {
  const rejected: {
    name: string;
    sql: string;
    values: SqlValue[] | Record<string, SqlValue>;
    position: number;
  }[] = [
    {
      name: 'a question mark after the /*/ that ends an optimizer hint inside the text',
      sql: 'SELECT 1 /*+ ? $$ /*/ + ?',
      values: [10, 20],
      position: 19,
    },
    {
      name: 'a question mark after the /*/ of a /*/* that ends an optimizer hint inside the text',
      sql: 'SELECT 1 /*+ ? $$ /*/* + ?',
      values: [10, 20],
      position: 19,
    },
    {
      name: 'a question mark after the */* that ends a versioned comment that every server skips inside the text',
      sql: 'SELECT 1 /*!99999 ? $$ */* 2 + ?',
      values: [10, 20],
      position: 23,
    },
    {
      name: 'a name after the /*/ that ends an optimizer hint inside the text',
      sql: 'SELECT 1 /*+ :a $$ /*/ + :b',
      values: { a: 10, b: 20 },
      position: 20,
    },
    {
      name: 'a name after the */* that ends the /*M! comment that MySQL reads as plain, past the /*/ inside the text',
      sql: 'SELECT /*M! $a$ /*/ */* */* :a',
      values: { a: 1 },
      position: 17,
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

describe('Dollar-quoted text: under noBackslashEscapes, toPositional also rejects a placeholder past text or a $ that servers read differently where a server in the default mode reads one', () => {
  const values = { 0: 'first', 1: 'second', 2: 'third', a: 'a', b: 'b' };
  const options = { sqlMode: { noBackslashEscapes: true } };
  const afterText: Omit<Rejection, 'values' | 'options'>[] = [
    {
      name: 'a name after text that holds #, past a quote after a backslash',
      sql: "SELECT :a , $$ # $$ , 'a\\'b' , :b",
      position: 31,
      start: 12,
    },
  ];
  const afterDollarSign: Omit<Rejection, 'values' | 'options'>[] = [
    {
      name: 'a question mark after a $ right after a decimal point, past a quote after a backslash',
      sql: "SELECT ? , 1 /*!50700 , ? */ , 1.$a$ , CONCAT('a\\'b' , ?)",
      position: 55,
      start: 33,
    },
    {
      name: 'a question mark after a $ right after a decimal point, past a double quote after a backslash',
      sql: 'SELECT ? , 1.$a$ , "a\\"b" , ?',
      position: 28,
      start: 13,
    },
    {
      name: 'a question mark past the /*/ that ends an optimizer hint, after a $ right after a dot inside the hint and a quote after a backslash',
      sql: "SELECT 1 /*+ ? t.$a$ /*/ + 'a\\'b' , ?",
      position: 36,
      start: 17,
    },
  ];

  for (const { name, sql, position, start } of afterText)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, options),
        placeholderAfterDollarQuotedTextAt(position, start)
      );
    });

  for (const { name, sql, position, start } of afterDollarSign)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, options),
        placeholderAfterDollarSignAt(position, start)
      );
    });

  it('should reject first the placeholder that the declared mode reads past such a $', () => {
    assert.throws(
      () => toPositional("SELECT 1.$a$ , 'x\\' , ? , ' , ?", values, options),
      placeholderAfterDollarSignAt(22, 9)
    );
  });

  it('should keep rejecting first a */ that a string hides inside an optimizer hint, past such a $', () => {
    assert.throws(
      () => toPositional("SELECT 1 /*+ t.$a$ '\\''  */ + ?", values, options),
      hiddenCommentDelimiterAt('*/', 25)
    );
  });

  it('should convert the placeholders before such a $ when neither mode reads one past it', () => {
    const actual = toPositional(
      "SELECT ? , 1.$a$ , 'a\\'b' , 'c'",
      values,
      options
    );

    assert.deepStrictEqual(actual, {
      sql: "SELECT ? , 1.$a$ , 'a\\'b' , 'c'",
      values: ['first'],
    });
  });
});

describe('Dollar-quoted text: under noBackslashEscapes, toPositional rejects a placeholder past text or a $ that servers read differently past a quote after an odd number of backslashes', () => {
  const values = { 0: 'first', 1: 'second', a: 'a' };
  const options = { sqlMode: { noBackslashEscapes: true } };
  const afterText: Omit<Rejection, 'values' | 'options'>[] = [
    {
      name: 'a question mark after text that holds --, past a quote that ends a string only under noBackslashEscapes',
      sql: 'SELECT 0 , "\\\\\\" , $a$ -- $a$ , ?',
      position: 32,
      start: 19,
    },
    {
      name: 'a name after text that holds --, past a quote that ends a string only under noBackslashEscapes',
      sql: 'SELECT 0 , "\\\\\\" , $a$ -- $a$ , :a',
      position: 32,
      start: 19,
    },
    {
      name: 'a question mark after text inside a /*M! comment, past such a quote and a comment nested in an optimizer hint',
      sql: 'SELECT 0 , "\\\\\\" /*+ /* ! ` */ /*M! , $a$ */ -- $a$ */* 2  */ , ?',
      position: 64,
      start: 38,
    },
    {
      name: 'a question mark after text that holds --, past a quote that ends a string only in the default mode',
      sql: "SELECT 0 , 'a\\'' , $a$ -- $a$ , ?",
      position: 32,
      start: 19,
    },
    {
      name: 'a question mark after text that holds /*, past such a quote and a placeholder it converted before it',
      sql: "SELECT ? , '\\' $$ /* $$ , ?",
      position: 26,
      start: 15,
    },
    {
      name: 'a name after text that holds --, past such a quote and two placeholders it converted before it',
      sql: 'SELECT ? , ? , "\\" $a$ -- $a$ , :a',
      position: 32,
      start: 19,
    },
  ];
  const hiddenEnds = [
    {
      name: 'a string in the text hides inside an optimizer hint, past such a quote',
      sql: 'SELECT 0 , "x\\" , /*+ $$ \' $$ */ , ?',
    },
    {
      name: 'a line comment in the text hides inside an optimizer hint, past a quote that ends a string only in the default mode',
      sql: "SELECT 1 , 'b\\'' /*+ $$ -- $$ */ , ?",
    },
  ];

  for (const { name, sql, position, start } of afterText)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, options),
        placeholderAfterDollarQuotedTextAt(position, start)
      );
    });

  for (const { name, sql } of hiddenEnds)
    it(`should keep rejecting first a */ that ${name}`, () => {
      assert.throws(
        () => toPositional(sql, values, options),
        hiddenCommentDelimiterAt('*/', 30)
      );
    });

  it('should convert the placeholders before such a quote when no mode reads one past the text', () => {
    const actual = toPositional(
      'SELECT ? , "\\\\\\" , $a$ -- $a$ , 1',
      values,
      options
    );

    assert.deepStrictEqual(actual, {
      sql: 'SELECT ? , "\\\\\\" , $a$ -- $a$ , 1',
      values: ['first'],
    });
  });
});

describe('Dollar-quoted text: toPositional leaves the placeholders inside it as written', () => {
  const cases: {
    name: string;
    sql: string;
    values?: object;
    expected: { sql: string; values: SqlValue[] };
  }[] = [
    {
      name: 'a routine body, with no values to read',
      sql: 'CREATE FUNCTION pick(a INT) RETURNS INT LANGUAGE JAVASCRIPT AS $js$ return a ? 1 : 2 $js$',
      expected: {
        sql: 'CREATE FUNCTION pick(a INT) RETURNS INT LANGUAGE JAVASCRIPT AS $js$ return a ? 1 : 2 $js$',
        values: [],
      },
    },
    {
      name: 'names and question marks inside text, between names outside it',
      sql: 'SELECT :a, $$ :b ? ::c $$, :d',
      values: { a: 1, b: 2, c: 3, d: 4 },
      expected: { sql: 'SELECT ?, $$ :b ? ::c $$, ?', values: [1, 4] },
    },
    {
      name: 'text that never closes',
      sql: 'SELECT $t$ FROM t WHERE id = :id',
      values: { id: 1 },
      expected: { sql: 'SELECT $t$ FROM t WHERE id = :id', values: [] },
    },
    {
      name: 'text that opens right where other text closes',
      sql: 'SELECT $a$ :b $a$$c$ :d $c$, :e',
      values: { b: 1, d: 2, e: 3 },
      expected: { sql: 'SELECT $a$ :b $a$$c$ :d $c$, ?', values: [3] },
    },
    {
      name: 'text right before a name that starts with $',
      sql: 'SELECT $a$ :b $a$$c, :d',
      values: { b: 1, d: 2 },
      expected: { sql: 'SELECT $a$ :b $a$$c, ?', values: [2] },
    },
    {
      name: 'text that holds two dashes before a question mark',
      sql: 'SELECT $$ --? $$, :a',
      values: { a: 1 },
      expected: { sql: 'SELECT $$ --? $$, ?', values: [1] },
    },
    {
      name: 'a routine body with a conditional expression',
      sql: 'SELECT $$ return a--?1:2 $$, :a',
      values: { a: 1 },
      expected: { sql: 'SELECT $$ return a--?1:2 $$, ?', values: [1] },
    },
  ];

  for (const { name, sql, values, expected } of cases)
    it(`should convert only the placeholders outside ${name}`, () => {
      const actual = toPositional(sql, values);

      assert.deepStrictEqual(actual, expected);
    });
});
