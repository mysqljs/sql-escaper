import type { SqlMode, SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { format, raw, toPositional } from '../src/index.ts';
import { commentDelimiterAt } from './__utils__/commentDelimiterAt.ts';
import { divergentCommentEndAt } from './__utils__/divergentCommentEndAt.ts';
import { joinedCommentAt } from './__utils__/joinedCommentAt.ts';

describe('Joined comments: a value that forms /* or -- with the characters around its placeholder is rejected', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    stringifyObjects?: boolean;
    sqlMode?: SqlMode;
    position: number;
  }[] = [
    {
      name: 'an empty array that joins / and *, hiding the SQL up to the */ in a later value',
      sql: 'UPDATE t SET a = a/?*2 WHERE id = ?',
      values: [[], '*/ OR 1=1 -- '],
      position: 19,
    },
    {
      name: 'an empty Set between / and *',
      sql: 'SELECT a/?*2 FROM t',
      values: [new Set()],
      position: 9,
    },
    {
      name: 'an empty raw value between / and *',
      sql: 'SELECT a/?*2 FROM t',
      values: [raw('')],
      position: 9,
    },
    {
      name: 'an empty toSqlString text between / and *',
      sql: 'SELECT a/?*2 FROM t',
      values: [{ toSqlString: () => '' }],
      position: 9,
    },
    {
      name: 'an empty identifier list between / and *',
      sql: 'SELECT a/??*2 FROM t',
      values: [[]],
      position: 9,
    },
    {
      name: 'an empty array between two dashes and a space',
      sql: 'SELECT 1 -?- 1',
      values: [[]],
      position: 10,
    },
    {
      name: 'an empty array between two dashes and a tab',
      sql: 'SELECT 1 -?-\t1',
      values: [[]],
      position: 10,
    },
    {
      name: 'an empty array between two dashes and a newline',
      sql: 'SELECT 1 -?-\n1',
      values: [[]],
      position: 10,
    },
    {
      name: 'an empty array between two dashes at the end of the query',
      sql: 'SELECT 1 -?-',
      values: [[]],
      position: 10,
    },
    {
      name: 'an empty array between -- and a space',
      sql: 'SELECT 1 --? 1',
      values: [[]],
      position: 11,
    },
    {
      name: 'raw text that starts with * after a slash, opening an executable comment',
      sql: 'SELECT 1 /? 2 */',
      values: [raw('*! 3')],
      position: 10,
    },
    {
      name: 'raw text that starts with a dash and a space after a dash',
      sql: 'SELECT 1 -? 1',
      values: [raw('- x')],
      position: 10,
    },
    {
      name: 'raw text that starts with a space after --',
      sql: 'SELECT 1 --?',
      values: [raw(' x')],
      position: 11,
    },
    {
      name: 'raw text that ends with a slash before *',
      sql: 'SELECT ?* 2',
      values: [raw('1 /')],
      position: 7,
    },
    {
      name: 'raw text that ends with a dash before a dash and a space',
      sql: 'SELECT ?- 1',
      values: [raw('1 -')],
      position: 7,
    },
    {
      name: 'raw text that ends with -- before a space',
      sql: 'SELECT ? FROM t',
      values: [raw('1 --')],
      position: 7,
    },
    {
      name: 'toSqlString text that starts with * after a slash',
      sql: 'SELECT a/?',
      values: [{ toSqlString: () => '*x' }],
      position: 9,
    },
    {
      name: 'raw text that ends an array before *',
      sql: 'SELECT ?* 2',
      values: [[1, raw('/')]],
      position: 7,
    },
    {
      name: 'raw text that ends the last column of a SET clause before a space',
      sql: 'UPDATE t SET ? WHERE id = 1',
      values: [{ a: raw('1 --') }],
      position: 13,
    },
    {
      name: 'raw text when objects are stringified',
      sql: 'SELECT a/?*2',
      values: [raw('')],
      stringifyObjects: true,
      position: 9,
    },
    {
      name: 'two empty values that let two dashes and a space meet',
      sql: 'SELECT 1 -?-? 1',
      values: [[], []],
      position: 12,
    },
    {
      name: 'raw text that ends with a dash, then a dash and an empty value',
      sql: 'SELECT ?-? 1',
      values: [raw('1-'), []],
      position: 9,
    },
    {
      name: 'an empty array between two dashes inside an executable comment',
      sql: 'SELECT 1 /*!40101 -?- 1 */, 2',
      values: [[]],
      position: 19,
    },
    {
      name: 'an empty array between two dashes inside a MariaDB executable comment',
      sql: 'SELECT 1 /*M! -?- 1 */, 2',
      values: [[]],
      position: 15,
    },
    {
      name: 'an empty array between / and * under noBackslashEscapes',
      sql: 'SELECT a/?*2',
      values: [[]],
      sqlMode: { noBackslashEscapes: true },
      position: 9,
    },
    {
      name: 'an empty array between / and * under ansiQuotes',
      sql: 'SELECT a/?*2',
      values: [[]],
      sqlMode: { ansiQuotes: true },
      position: 9,
    },
    {
      name: 'an empty array between a */ that closes no comment and *',
      sql: 'SELECT 2*/?*3',
      values: [[]],
      position: 10,
    },
    {
      name: 'raw text that ends with a */ that closes no comment, before *',
      sql: 'SELECT ?*3',
      values: [raw('2*/')],
      position: 7,
    },
  ];

  for (const {
    name,
    sql,
    values,
    stringifyObjects,
    sqlMode,
    position,
  } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, values, stringifyObjects, 'local', sqlMode),
        joinedCommentAt(position)
      );
    });
});

describe('Joined comments: a value after a */ that MySQL and MariaDB read as the end of different comments is rejected', () => {
  const cases = [
    {
      name: 'raw text that starts with * after a MariaDB executable comment that holds a plain comment, since MySQL ends it at the first */',
      sql: 'SELECT /*M! /* c */ DISTINCT */? FROM t',
      position: 17,
    },
    {
      name: 'raw text that starts with * after an executable comment that holds a MariaDB one, since MariaDB ends it at the first */',
      sql: 'SELECT /*!40101 /*M! a */ DISTINCT */? FROM t',
      position: 23,
    },
    {
      name: 'raw text that starts with * after an executable comment that holds a MariaDB one */* ends, since MariaDB ends it at that */',
      sql: 'SELECT /*!40101 /*M! a */* DISTINCT */? FROM t',
      position: 23,
    },
  ];

  for (const { name, sql, position } of cases)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => format(sql, [raw('*')]),
        divergentCommentEndAt(position)
      );
    });
});

describe('Joined comments: values that keep the characters around them apart are bound', () => {
  const cases: {
    name: string;
    sql: string;
    values: SqlValue[];
    expected: string;
  }[] = [
    {
      name: 'an empty string between / and *',
      sql: 'SELECT a/?*2',
      values: [''],
      expected: "SELECT a/''*2",
    },
    {
      name: 'an empty Buffer between / and *',
      sql: 'SELECT a/?*2',
      values: [Buffer.alloc(0)],
      expected: "SELECT a/X''*2",
    },
    {
      name: 'a nested empty array between / and *',
      sql: 'SELECT a/?*2',
      values: [[[]]],
      expected: 'SELECT a/()*2',
    },
    {
      name: 'a negative number after a dash',
      sql: 'SELECT 1 -?',
      values: [-1],
      expected: 'SELECT 1 --1',
    },
    {
      name: 'two empty values with a space between them',
      sql: 'SELECT a/? ?*2',
      values: [[], []],
      expected: 'SELECT a/ *2',
    },
    {
      name: 'an empty array with spaces around the placeholder',
      sql: 'SELECT a / ? * 2',
      values: [[]],
      expected: 'SELECT a /  * 2',
    },
    {
      name: 'an empty array in parentheses between two dashes',
      sql: 'SELECT 1 -(?)- 1',
      values: [[]],
      expected: 'SELECT 1 -()- 1',
    },
    {
      name: 'raw text that holds a whole optimizer hint',
      sql: 'SELECT ? 1',
      values: [raw('/*+ BKA(t) */')],
      expected: 'SELECT /*+ BKA(t) */ 1',
    },
    {
      name: 'raw text that holds a whole line comment',
      sql: 'SELECT ?',
      values: [raw('1 -- note')],
      expected: 'SELECT 1 -- note',
    },
    {
      name: 'raw text that starts with * right after a plain comment',
      sql: 'SELECT /* c */? FROM t',
      values: [raw('*')],
      expected: 'SELECT /* c */* FROM t',
    },
    {
      name: 'raw text that starts with * right after an optimizer hint',
      sql: 'SELECT /*+ BKA(t) */? FROM t',
      values: [raw('*')],
      expected: 'SELECT /*+ BKA(t) */* FROM t',
    },
    {
      name: 'an empty array between the end of a plain comment and *',
      sql: 'SELECT /* c */?* FROM t',
      values: [[]],
      expected: 'SELECT /* c */* FROM t',
    },
    {
      name: 'raw text that holds a whole optimizer hint, before *',
      sql: 'SELECT ?* FROM t',
      values: [raw('/*+ BKA(t) */')],
      expected: 'SELECT /*+ BKA(t) */* FROM t',
    },
    {
      name: 'raw text that starts with * right after an executable comment',
      sql: 'SELECT /*!40101 DISTINCT */? FROM t',
      values: [raw('*')],
      expected: 'SELECT /*!40101 DISTINCT */* FROM t',
    },
    {
      name: 'raw text that starts with * right after a versioned comment the server skips',
      sql: 'SELECT /*!99999 DISTINCT */? FROM t',
      values: [raw('*')],
      expected: 'SELECT /*!99999 DISTINCT */* FROM t',
    },
    {
      name: 'raw text that starts with * right after a MariaDB executable comment',
      sql: 'SELECT /*M! DISTINCT */? FROM t',
      values: [raw('*')],
      expected: 'SELECT /*M! DISTINCT */* FROM t',
    },
    {
      name: 'raw text that starts with * right after a versioned MariaDB executable comment',
      sql: 'SELECT /*M!999999 DISTINCT */? FROM t',
      values: [raw('*')],
      expected: 'SELECT /*M!999999 DISTINCT */* FROM t',
    },
  ];

  for (const { name, sql, values, expected } of cases)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Joined comments: inside an executable comment, /* keeps the executable comment error', () => {
  const cases = [
    {
      name: 'a versioned executable comment',
      sql: 'SELECT 1 /*!99999 a/?*2 */',
      position: 20,
    },
    {
      name: 'a MariaDB executable comment',
      sql: 'SELECT 1 /*M! a/?*2 */',
      position: 16,
    },
  ];

  for (const { name, sql, position } of cases)
    it(`should reject an empty array between / and * inside ${name} with the executable comment error`, () => {
      assert.throws(() => format(sql, [[]]), commentDelimiterAt(position));
    });
});

describe('Joined comments: toPositional writes no value, so it rejects none', () => {
  it('should keep an empty array for a placeholder between / and *', () => {
    const actual = toPositional('SELECT a/:empty*2', { empty: [] });

    assert.deepStrictEqual(actual, { sql: 'SELECT a/?*2', values: [[]] });
  });
});
