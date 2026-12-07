/**
 * Adapted from https://github.com/mysqljs/sqlstring/blob/cd528556b4b6bcf300c3db515026935dedf7cfa1/test/unit/test-js
 * MIT LICENSE: https://github.com/mysqljs/sqlstring/blob/cd528556b4b6bcf300c3db515026935dedf7cfa1/LICENSE
 */

import type { EscapeIdOptions, EscapeOptions } from '../src/index.ts';
import { Buffer } from 'node:buffer';
import vm from 'node:vm';
import { assert, test } from 'poku';
import { escape, escapeId, expand, format, raw } from '../src/index.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';
import { nonFiniteNumber } from './__utils__/nonFiniteNumber.ts';
import { noOwnName } from './__utils__/noOwnName.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };
const sqlStrings: EscapeOptions = { unsafe: { toSqlString: true } };
const qualifiedNames: EscapeIdOptions = { unsafe: { qualifiedNames: true } };

test('value is quoted', () => {
  assert.strictEqual(escapeId('id'), '`id`');
});

test('value can be a number', () => {
  assert.strictEqual(escapeId(42), '`42`');
});

test('value that is a plain object throws', () => {
  assert.throws(() => escapeId({}), noOwnName);
});

test('value toString is called', () => {
  assert.strictEqual(
    escapeId({
      toString: () => 'foo',
    }),
    '`foo`'
  );
});

test('value toString is quoted', () => {
  assert.strictEqual(
    escapeId({
      toString: () => 'f`oo',
    }),
    '`f``oo`'
  );
});

test('value containing escapes is quoted', () => {
  assert.strictEqual(escapeId('i`d'), '`i``d`');
});

test('value containing separator is quoted', () => {
  assert.strictEqual(escapeId('id1.id2', qualifiedNames), '`id1`.`id2`');
});

test('value containing separator and escapes is quoted', () => {
  assert.strictEqual(escapeId('id`1.i`d2', qualifiedNames), '`id``1`.`i``d2`');
});

test('value containing separator is fully escaped unless qualifiedNames is set', () => {
  assert.strictEqual(escapeId('id1.id2'), '`id1.id2`');
});

test('arrays are turned into identifier lists', () => {
  assert.strictEqual(
    escapeId(['a', 'b', 't.c'], qualifiedNames),
    '`a`, `b`, `t`.`c`'
  );
});

test('nested arrays are flattened', () => {
  assert.strictEqual(
    escapeId(['a', ['b', ['t.c']]], qualifiedNames),
    '`a`, `b`, `t`.`c`'
  );
});

test('undefined -> NULL', () => {
  assert.strictEqual(escape(undefined), 'NULL');
});

test('null -> NULL', () => {
  assert.strictEqual(escape(null), 'NULL');
});

test('booleans convert to strings', () => {
  assert.strictEqual(escape(false), 'false');
  assert.strictEqual(escape(true), 'true');
});

test('numbers convert to strings', () => {
  assert.strictEqual(escape(5), '5');
});

test('raw not escaped', () => {
  assert.strictEqual(escape(raw('NOW()')), 'NOW()');
});

test('objects are turned into key value pairs', () => {
  assert.strictEqual(
    escape({ a: 'b', c: 'd' }, expandObjects),
    "`a` = 'b', `c` = 'd'"
  );
});

test('objects are quoted strings unless expandObjects is true', () => {
  assert.strictEqual(escape({ a: 'b', c: 'd' }), "'[object Object]'");
});

test('objects function properties are ignored', () => {
  assert.strictEqual(
    escape({ a: 'b', c: () => {} }, expandObjects),
    "`a` = 'b'"
  );
});

test('object values toSqlString is called', () => {
  assert.strictEqual(
    escape(
      {
        id: {
          toSqlString: () => 'LAST_INSERT_ID()',
        },
      },
      { unsafe: { expandObjects: true, toSqlString: true } }
    ),
    '`id` = LAST_INSERT_ID()'
  );
});

test('objects toSqlString is called', () => {
  assert.strictEqual(
    escape(
      {
        toSqlString: () => '@foo_id',
      },
      sqlStrings
    ),
    '@foo_id'
  );
});

test('objects toSqlString is not quoted', () => {
  assert.strictEqual(
    escape(
      {
        toSqlString: () => 'CURRENT_TIMESTAMP()',
      },
      sqlStrings
    ),
    'CURRENT_TIMESTAMP()'
  );
});

test('nested objects are cast to strings', () => {
  assert.strictEqual(
    escape({ a: { nested: true } }, expandObjects),
    "`a` = '[object Object]'"
  );
});

test('nested objects use toString', () => {
  assert.strictEqual(
    escape(
      {
        a: {
          toString: () => 'foo',
        },
      },
      expandObjects
    ),
    "`a` = 'foo'"
  );
});

test('nested objects use toString is quoted', () => {
  assert.strictEqual(
    escape(
      {
        a: {
          toString: () => "f'oo",
        },
      },
      expandObjects
    ),
    "`a` = 'f\\'oo'"
  );
});

test('arrays are turned into lists', () => {
  assert.strictEqual(escape([1, 2, 'c']), "1, 2, 'c'");
});

test('nested arrays are turned into grouped lists', () => {
  assert.strictEqual(
    escape([
      [1, 2, 3],
      [4, 5, 6],
      ['a', 'b', { nested: true }],
    ]),
    "(1, 2, 3), (4, 5, 6), ('a', 'b', '[object Object]')"
  );
});

test('nested objects inside arrays are cast to strings', () => {
  assert.strictEqual(
    escape([1, { nested: true }, 2]),
    "1, '[object Object]', 2"
  );
});

test('nested objects inside arrays use toString', () => {
  assert.strictEqual(
    escape([
      1,
      {
        toString: () => 'foo',
      },
      2,
    ]),
    "1, 'foo', 2"
  );
});

test('strings are quoted', () => {
  assert.strictEqual(escape('Super'), "'Super'");
});

test('\\0 gets escaped', () => {
  assert.strictEqual(escape('Sup\0er'), "'Sup\\0er'");
  assert.strictEqual(escape('Super\0'), "'Super\\0'");
});

test('\\b gets escaped', () => {
  assert.strictEqual(escape('Sup\ber'), "'Sup\\ber'");
  assert.strictEqual(escape('Super\b'), "'Super\\b'");
});

test('\\n gets escaped', () => {
  assert.strictEqual(escape('Sup\ner'), "'Sup\\ner'");
  assert.strictEqual(escape('Super\n'), "'Super\\n'");
});

test('\\r gets escaped', () => {
  assert.strictEqual(escape('Sup\rer'), "'Sup\\rer'");
  assert.strictEqual(escape('Super\r'), "'Super\\r'");
});

test('\\t gets escaped', () => {
  assert.strictEqual(escape('Sup\ter'), "'Sup\\ter'");
  assert.strictEqual(escape('Super\t'), "'Super\\t'");
});

test('\\\\ gets escaped', () => {
  assert.strictEqual(escape('Sup\\er'), "'Sup\\\\er'");
  assert.strictEqual(escape('Super\\'), "'Super\\\\'");
});

test('\\u001a (ascii 26) gets replaced with \\Z', () => {
  assert.strictEqual(escape('Sup\u001aer'), "'Sup\\Zer'");
  assert.strictEqual(escape('Super\u001a'), "'Super\\Z'");
});

test('single quotes get escaped', () => {
  assert.strictEqual(escape("Sup'er"), "'Sup\\'er'");
  assert.strictEqual(escape("Super'"), "'Super\\''");
});

test('double quotes get escaped', () => {
  assert.strictEqual(escape('Sup"er'), "'Sup\\\"er'");
  assert.strictEqual(escape('Super"'), "'Super\\\"'");
});

test('dates are converted to YYYY-MM-DD HH:II:SS.sss', () => {
  const expected = '2012-05-07 11:42:03.002';
  const date = new Date(2012, 4, 7, 11, 42, 3, 2);
  const string = escape(date);

  assert.strictEqual(string, `'${expected}'`);
});

test('dates are converted to specified time zone "Z"', () => {
  const expected = '2012-05-07 11:42:03.002';
  const date = new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2));
  const string = escape(date, { timezone: 'Z' });

  assert.strictEqual(string, `'${expected}'`);
});

test('dates are converted to specified time zone "+01"', () => {
  const expected = '2012-05-07 12:42:03.002';
  const date = new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2));
  const string = escape(date, { timezone: '+01' });

  assert.strictEqual(string, `'${expected}'`);
});

test('dates are converted to specified time zone "+0200"', () => {
  const expected = '2012-05-07 13:42:03.002';
  const date = new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2));
  const string = escape(date, { timezone: '+0200' });

  assert.strictEqual(string, `'${expected}'`);
});

test('dates are converted to specified time zone "-05:00"', () => {
  const expected = '2012-05-07 06:42:03.002';
  const date = new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2));
  const string = escape(date, { timezone: '-05:00' });

  assert.strictEqual(string, `'${expected}'`);
});

test('dates are converted to UTC for unknown time zone', () => {
  const expected = '2012-05-07 11:42:03.002';
  const date = new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2));
  const string = escape(date, { timezone: 'foo' });

  assert.strictEqual(string, `'${expected}'`);
});

test('invalid dates are converted to null', () => {
  const date = new Date(Number.NaN);
  const string = escape(date);

  assert.strictEqual(string, 'NULL');
});

test('dates from other isolates are converted', () => {
  const expected = '2012-05-07 11:42:03.002';
  const date = vm.runInNewContext('new Date(2012, 4, 7, 11, 42, 3, 2)');
  const string = escape(date);

  assert.strictEqual(string, `'${expected}'`);
});

test('buffers are converted to hex', () => {
  const buffer = Buffer.from([0, 1, 254, 255]);
  const string = escape(buffer);

  assert.strictEqual(string, "X'0001feff'");
});

test('buffers object cannot inject SQL', () => {
  const buffer = Buffer.from([0, 1, 254, 255]);

  buffer.toString = () => "00' OR '1'='1";

  const string = escape(buffer);

  assert.strictEqual(string, "X'00\\' OR \\'1\\'=\\'1'");
});

test('NaN throws', () => {
  assert.throws(() => escape(Number.NaN), nonFiniteNumber('NaN'));
});

test('Infinity throws', () => {
  assert.throws(
    () => escape(Number.POSITIVE_INFINITY),
    nonFiniteNumber('Infinity')
  );
});

test('question marks are replaced with escaped array values', () => {
  const sql = format('? and ?', ['a', 'b']);

  assert.strictEqual(sql, "'a' and 'b'");
});

test('double quest marks are replaced with escaped id', () => {
  const sql = format('SELECT * FROM ?? WHERE id = ?', ['table', 42]);

  assert.strictEqual(sql, 'SELECT * FROM `table` WHERE id = 42');
});

test('triple question marks are ignored', () => {
  const sql = format('? or ??? and ?', ['foo', 'bar', 'fizz', 'buzz']);

  assert.strictEqual(sql, "'foo' or ??? and 'bar'");
});

test('extra question marks are left untouched', () => {
  const sql = format('? and ?', ['a']);

  assert.strictEqual(sql, "'a' and ?");
});

test('extra arguments are not used', () => {
  const sql = format('? and ?', ['a', 'b', 'c']);

  assert.strictEqual(sql, "'a' and 'b'");
});

test('question marks within values do not cause issues', () => {
  const sql = format('? and ?', ['hello?', 'b']);

  assert.strictEqual(sql, "'hello?' and 'b'");
});

test('undefined is ignored', () => {
  const sql = format('?', undefined, { unsafe: { expandObjects: true } });

  assert.strictEqual(sql, '?');
});

test('unsafe objects is not converted to values', () => {
  const sql = format('?', [{ hello: 'world' }], {
    unsafe: { expandObjects: true },
  });

  assert.strictEqual(sql, "'[object Object]'");
});

test('objects is converted to values', () => {
  const sql = format('SET ?', [{ hello: 'world' }], {
    unsafe: { expandObjects: true },
  });

  assert.strictEqual(sql, "SET `hello` = 'world'");
});

test('objects is not converted to values', () => {
  const fromPlainObject = format('?', [{ hello: 'world' }]);
  const fromToString = format('?', [
    {
      toString: () => 'hello',
    },
  ]);
  const fromToSqlString = format(
    '?',
    [
      {
        toSqlString: () => '@foo',
      },
    ],
    sqlStrings
  );

  assert.strictEqual(fromPlainObject, "'[object Object]'");
  assert.strictEqual(fromToString, "'hello'");
  assert.strictEqual(fromToSqlString, '@foo');
});

test('sql is untouched if no values are provided', () => {
  const sql = format('SELECT ??');

  assert.strictEqual(sql, 'SELECT ??');
});

test('sql is untouched if values are provided but there are no placeholders', () => {
  const sql = format('SELECT COUNT(*) FROM table', ['a', 'b']);

  assert.strictEqual(sql, 'SELECT COUNT(*) FROM table');
});

test('rejects number', () => {
  assert.throws(
    // @ts-expect-error: testing a number as the raw SQL at runtime
    () => raw(42),
    { name: 'TypeError', message: 'argument sql must be a string' }
  );
});

test('rejects undefined', () => {
  assert.throws(
    // @ts-expect-error: testing a missing raw SQL at runtime
    () => raw(),
    { name: 'TypeError', message: 'argument sql must be a string' }
  );
});

test('toSqlString returns sql as-is', () => {
  assert.strictEqual(
    raw("NOW() AS 'current_time'").toSqlString(),
    "NOW() AS 'current_time'"
  );
});

test('objects with no column throw when marked with expand', () => {
  assert.throws(() => escape(expand({}, { columns: [] })), noColumnToSet);
  assert.throws(
    () => escape(expand(new Map(), { columns: [] })),
    noColumnToSet
  );
  assert.throws(
    () => escape(expand({ fn: () => {} }, { columns: ['fn'] })),
    noColumnToSet
  );
});

test('placeholders work with arithmetic operators', () => {
  const sql = format('SELECT ? - ? + ? / ?', [10, 3, 20, 4]);

  assert.strictEqual(sql, 'SELECT 10 - 3 + 20 / 4');
});
