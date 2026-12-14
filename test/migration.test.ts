import type { Raw, SqlValue } from '../src/index.ts';
import { Buffer } from 'node:buffer';
import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  createOptions,
  escape,
  escapeId,
  expand,
  isExpand,
  raw,
  toPositional,
} from '../src/index.ts';
import { columnsNotGiven } from './__utils__/columnsNotGiven.ts';
import { format } from './__utils__/format.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';
import { invalidTimezone } from './__utils__/invalidTimezone.ts';
import { listAsColumnValue } from './__utils__/listAsColumnValue.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';
import { listNotOneValue } from './__utils__/listNotOneValue.ts';
import { nonFiniteNumber } from './__utils__/nonFiniteNumber.ts';
import { noOwnName } from './__utils__/noOwnName.ts';
import { noTextToWrite } from './__utils__/noTextToWrite.ts';
import { passesFor } from './__utils__/passesFor.ts';
import { placeholderAfterDollarQuotedTextAt } from './__utils__/placeholderAfterDollarQuotedTextAt.ts';
import { placeholderInDollarQuotedTextAt } from './__utils__/placeholderInDollarQuotedTextAt.ts';
import { sqlNotString } from './__utils__/sqlNotString.ts';
import { sqlStringResultNotSql } from './__utils__/sqlStringResultNotSql.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';
import { valuesNotArray } from './__utils__/valuesNotArray.ts';

const seen = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const noBackslashEscapes = { noBackslashEscapes: true };
const typeError = { name: 'TypeError' };
const qualifiedNames = { unsafe: { qualifiedNames: true } };
const expandObjectsAndQualifiedNames = {
  unsafe: { expandObjects: true, qualifiedNames: true },
};
const joinedUpdate =
  'UPDATE users JOIN accounts ON accounts.id = users.id SET ?';
const splitKey =
  'UPDATE users JOIN accounts ON accounts.id = users.id SET `accounts`.`balance` = 0';

describe('Migrating from 1.x: the settings of each call move into one options object, writing the same SQL', () => {
  it('should write with format what format(sql, values, stringifyObjects, timezone, sqlMode) wrote', () => {
    const actual = format(
      'UPDATE users SET ? WHERE id = ?',
      [expand({ name: "it's", seen }, { columns: ['name', 'seen'] }), 1],
      { timezone: 'Z', sqlMode: noBackslashEscapes }
    );

    assert.strictEqual(
      actual,
      "UPDATE users SET `name` = 'it''s', `seen` = '2026-01-02 03:04:05.000' WHERE id = 1"
    );
  });

  it('should write with escape what escape(value, stringifyObjects, timezone, sqlMode) wrote', () => {
    const actual = escape(seen, {
      timezone: '+02:00',
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(actual, "'2026-01-02 05:04:05.000'");
  });

  it('should convert with toPositional what toPositional(sql, values, sqlMode) converted', () => {
    const actual = toPositional(
      'SELECT "dir\\" FROM t WHERE id = :id',
      { id: 1 },
      { sqlMode: { ansiQuotes: true } }
    );

    assert.deepStrictEqual(actual, {
      sql: 'SELECT "dir\\" FROM t WHERE id = ?',
      values: [1],
    });
  });

  it('should write with escape what arrayToList, objectToValues, dateToString, temporalToString, and bufferToString wrote', () => {
    const options = { timezone: 'Z', sqlMode: noBackslashEscapes };
    const offset = { timezone: '+02:00', sqlMode: noBackslashEscapes };
    const list = escape(["it's", seen], options);
    const values = escape(
      expand({ name: "it's", seen }, { columns: ['name', 'seen'] }),
      options
    );
    const date = escape(seen, offset);
    const instant = escape(
      Temporal.Instant.from('2026-01-02T03:04:05Z'),
      offset
    );
    const buffer = escape(Buffer.from([0, 1, 254, 255]));

    assert.strictEqual(list, "'it''s', '2026-01-02 03:04:05.000'");
    assert.strictEqual(
      values,
      "`name` = 'it''s', `seen` = '2026-01-02 03:04:05.000'"
    );
    assert.strictEqual(date, "'2026-01-02 05:04:05.000'");
    assert.strictEqual(instant, "'2026-01-02 05:04:05.000'");
    assert.strictEqual(buffer, "X'0001feff'");
  });
});

describe('Migrating from 1.x: a function passed straight to map receives the index where the options go', () => {
  const names = ['app.users', 'app.posts'];
  const values = ["it's", { id: 1 }];

  it('should throw for escapeId and escape passed straight to map', () => {
    // @ts-expect-error: testing the index map passes where the options go
    assert.throws(() => names.map(escapeId), typeError);
    // @ts-expect-error: testing the index map passes where the options go
    assert.throws(() => values.map(escape), typeError);
  });

  it('should quote and escape each item with the call wrapped, or the whole list at once', () => {
    const quoted = names.map((name) => escapeId(name, qualifiedNames));
    const quotedList = escapeId(names, qualifiedNames);
    const escaped = values.map((value) => escape(value));
    const escapedList = escape(values);

    assert.deepStrictEqual(quoted, ['`app`.`users`', '`app`.`posts`']);
    assert.strictEqual(quotedList, '`app`.`users`, `app`.`posts`');
    assert.deepStrictEqual(escaped, ["'it\\'s'", "'[object Object]'"]);
    assert.strictEqual(escapedList, "'it\\'s', '[object Object]'");
  });

  it('should quote each name whole with the call wrapped, or the whole list at once', () => {
    const quoted = names.map((name) => escapeId(name));
    const quotedList = escapeId(names);

    assert.deepStrictEqual(quoted, ['`app.users`', '`app.posts`']);
    assert.strictEqual(quotedList, '`app.users`, `app.posts`');
  });
});

describe('Migrating from 1.x: format takes its query only as a string', () => {
  it('should write with the text of a String object what format wrote for the String object, which now throws', () => {
    // biome-ignore lint/style/useConsistentBuiltinInstantiation: testing the String object 1.x read as its text
    const query = new String('SELECT * FROM users WHERE id = ?');
    const actual = format(String(query), [42]);

    assert.strictEqual(actual, 'SELECT * FROM users WHERE id = 42');
    assert.throws(
      // @ts-expect-error: testing the String object 1.x read as its text
      () => format(query, [42]),
      sqlNotString
    );
  });

  it('should throw for a number given as the query, which format returned as it was given', () => {
    assert.throws(
      // @ts-expect-error: testing the number 1.x returned as it was given
      () => format(42),
      sqlNotString
    );
  });
});

describe('Migrating from 1.x: a value inside dollar-quoted text throws, and a routine body goes whole as a value', () => {
  it('should write the body as a value where format wrote a value inside the body, which now throws', () => {
    const actual = format('CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS ?', [
      "return 'hello'",
    ]);

    assert.strictEqual(
      actual,
      "CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS 'return \\'hello\\''"
    );
    assert.throws(
      () =>
        format('CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS $$return ?$$', [
          'hello',
        ]),
      placeholderInDollarQuotedTextAt(57, 48)
    );
  });

  it('should throw for a name after text that servers read differently, which toPositional converted', () => {
    assert.throws(
      () =>
        toPositional(
          "CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT AS $$return 'hello'$$; SELECT :note",
          { note: 'hello' }
        ),
      placeholderAfterDollarQuotedTextAt(75, 48)
    );
  });

  it('should leave as written a placeholder inside the body, which toPositional converted', () => {
    const actual = toPositional(
      'CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT COMMENT :note AS $$return a ? 1 : 2$$',
      { note: 'hello' }
    );

    assert.deepStrictEqual(actual, {
      sql: 'CREATE PROCEDURE greet() LANGUAGE JAVASCRIPT COMMENT ? AS $$return a ? 1 : 2$$',
      values: ['hello'],
    });
  });
});

describe('Migrating from 1.x: toPositional throws where servers read a placeholder differently around an executable comment', () => {
  it('should throw for a name after a line comment that holds the */ of the comment, which toPositional left as written', () => {
    assert.throws(
      () =>
        toPositional(
          'SELECT * FROM posts /*!80000 FORCE INDEX (created) -- 8.0 and later */ WHERE author_id = :id',
          { id: 1 }
        ),
      hiddenCommentDelimiterAt('*/', 68)
    );
  });

  it('should convert the name once the line comment leaves the comment', () => {
    const actual = toPositional(
      'SELECT * FROM posts /*!80000 FORCE INDEX (created) */ WHERE author_id = :id -- 8.0 and later',
      { id: 1 }
    );

    assert.deepStrictEqual(actual, {
      sql: 'SELECT * FROM posts /*!80000 FORCE INDEX (created) */ WHERE author_id = ? -- 8.0 and later',
      values: [1],
    });
  });
});

describe('Migrating from 1.x: format takes its values in an array', () => {
  it('should write with the value in an array what format wrote for a single value, which now throws', () => {
    const actual = format('SELECT * FROM users WHERE id = ?', [42]);

    assert.strictEqual(actual, 'SELECT * FROM users WHERE id = 42');
    assert.throws(
      // @ts-expect-error: testing the single value 1.x wrapped in an array
      () => format('SELECT * FROM users WHERE id = ?', 42),
      valuesNotArray('number')
    );
  });

  it('should return with the values left out what format returned for null, which now throws', () => {
    const actual = format('SELECT * FROM users WHERE id = ?');

    assert.strictEqual(actual, 'SELECT * FROM users WHERE id = ?');
    assert.throws(
      // @ts-expect-error: testing the null 1.x read as no values
      () => format('SELECT * FROM users WHERE id = ?', null),
      valuesNotArray('null')
    );
  });
});

describe('Migrating from 1.x: a number that is not finite throws instead of being written as a column name', () => {
  it('should throw for NaN, Infinity, and -Infinity, which 1.x wrote as they are', () => {
    assert.throws(
      () => format('SELECT * FROM t LIMIT ?', [Number('abc')]),
      nonFiniteNumber('NaN')
    );
    assert.throws(
      () => format('SELECT * FROM t WHERE a = ?', [Number.POSITIVE_INFINITY]),
      nonFiniteNumber('Infinity')
    );
    assert.throws(
      () => escape(Number.NEGATIVE_INFINITY),
      nonFiniteNumber('-Infinity')
    );
  });

  it('should compare with a column named NaN bound to ??', () => {
    const actual = format('SELECT * FROM t WHERE a = ??', ['NaN']);

    assert.strictEqual(actual, 'SELECT * FROM t WHERE a = `NaN`');
  });
});

describe('Migrating from 1.x: only a marked object expands, and the unsafe use expandObjects keeps the expansion of an unmarked one', () => {
  it('should throw for stringifyObjects as for any unknown option', () => {
    assert.throws(
      // @ts-expect-error: testing the option 2.0 removed
      () => escape({ id: 1 }, { stringifyObjects: true }),
      unknownOption('stringifyObjects', 'timezone, sqlMode, and unsafe')
    );
    assert.throws(
      // @ts-expect-error: testing the option 2.0 removed
      () => format('UPDATE t SET ?', [{ id: 1 }], { stringifyObjects: false }),
      unknownOption('stringifyObjects', 'timezone, sqlMode, and unsafe')
    );
  });

  it('should write with the options left out what stringifyObjects: true, or another truthy value, wrote', () => {
    const escaped = escape({ id: 1 });
    const formatted = format('SELECT * FROM t WHERE a = ?', [{ id: 1 }]);

    assert.strictEqual(escaped, "'[object Object]'");
    assert.strictEqual(
      formatted,
      "SELECT * FROM t WHERE a = '[object Object]'"
    );
  });

  it('should throw for an unmarked object or Map where SET or ON DUPLICATE KEY UPDATE expects key = value pairs, where stringifyObjects: true wrote it as a string', () => {
    assert.throws(
      () =>
        format('UPDATE users SET ? WHERE id = ?', [
          new Map([['name', 'Ana']]),
          1,
        ]),
      unmarkedObjectToSet
    );
    assert.throws(
      () => format('UPDATE t SET ?', [{ toString: () => '1.50' }]),
      unmarkedObjectToSet
    );
    assert.throws(
      () =>
        format('INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?', [
          { name: 'Ana' },
        ]),
      unmarkedObjectToSet
    );
  });

  it('should expand in format an object marked with its columns as stringifyObjects left out or false expanded the unmarked object in SET', () => {
    const actual = format('UPDATE users SET ? WHERE id = ?', [
      expand({ name: 'Ana' }, { columns: ['name'] }),
      1,
    ]);

    assert.strictEqual(actual, "UPDATE users SET `name` = 'Ana' WHERE id = 1");
    assert.throws(
      () => format('UPDATE users SET ? WHERE id = ?', [{ name: 'Ana' }, 1]),
      unmarkedObjectToSet
    );
  });

  it('should expand in format the unmarked object in SET with expandObjects, as stringifyObjects left out or false did', () => {
    const actual = format(
      'UPDATE users SET ? WHERE id = ?',
      [{ name: 'Ana' }, 1],
      { unsafe: { expandObjects: true } }
    );

    assert.strictEqual(actual, "UPDATE users SET `name` = 'Ana' WHERE id = 1");
  });

  it('should expand in escape an object marked with its columns, or the unmarked object with expandObjects, as stringifyObjects left out or null did', () => {
    const marked = escape(expand({ name: 'Ana' }, { columns: ['name'] }));
    const bridged = escape(
      { name: 'Ana' },
      { unsafe: { expandObjects: true } }
    );

    assert.strictEqual(marked, "`name` = 'Ana'");
    assert.strictEqual(bridged, "`name` = 'Ana'");
  });

  it('should write with escape and the options left out what stringifyObjects: false, 0, or an empty string wrote', () => {
    const actual = escape({ id: 1 });

    assert.strictEqual(actual, "'[object Object]'");
  });

  it('should expand with the columns in an options object what expand(value, columns) expanded', () => {
    const actual = escape(
      expand({ name: 'Ana', role: 'admin' }, { columns: ['name'] })
    );

    assert.strictEqual(actual, "`name` = 'Ana'");
  });

  it('should expand with every column named, or with allColumns, what expand(value) expanded, which now throws', () => {
    const value = { name: 'Ana', role: 'admin' };
    const named = escape(expand(value, { columns: ['name', 'role'] }));
    const everyKey = escape(expand(value, { unsafe: { allColumns: true } }));

    assert.strictEqual(named, "`name` = 'Ana', `role` = 'admin'");
    assert.strictEqual(everyKey, "`name` = 'Ana', `role` = 'admin'");
    // @ts-expect-error: testing the 1.x call without the columns
    assert.throws(() => expand(value), columnsNotGiven);
  });
});

describe('Migrating from 1.x: a list as the value of a column sets it to one value', () => {
  const sql = 'UPDATE posts SET ? WHERE id = 1';

  it('should throw for a key holding an empty list or a list of several values, which 1.x wrote after the column', () => {
    assert.throws(
      () => format(sql, [expand({ tags: ['a', 'b'] }, { columns: ['tags'] })]),
      listNotOneValue
    );
    assert.throws(
      () => format(sql, [expand({ tags: [] }, { columns: ['tags'] })]),
      listNotOneValue
    );
    assert.throws(
      () => format(sql, [expand({ tags: [[1, 2]] }, { columns: ['tags'] })]),
      listNotOneValue
    );
  });

  it('should write a list of one value as that value, and the values joined into one string', () => {
    const one = format(sql, [expand({ tags: ['a'] }, { columns: ['tags'] })]);
    const nested = format(sql, [
      expand({ tags: [[1]] }, { columns: ['tags'] }),
    ]);
    const joined = format(sql, [
      expand({ tags: ['a', 'b'].join(',') }, { columns: ['tags'] }),
    ]);

    assert.strictEqual(one, "UPDATE posts SET `tags` = 'a' WHERE id = 1");
    assert.strictEqual(nested, 'UPDATE posts SET `tags` = (1) WHERE id = 1');
    assert.strictEqual(joined, "UPDATE posts SET `tags` = 'a,b' WHERE id = 1");
  });

  it('should throw for a list of several values bound to column = ?, which 1.x wrote after the column, and write them joined into one string', () => {
    const columnValueSql = 'UPDATE posts SET `tags` = ? WHERE id = 1';
    const joined = format(columnValueSql, [['a', 'b'].join(',')]);

    assert.throws(
      () => format(columnValueSql, [['a', 'b']]),
      listAsColumnValue
    );
    assert.strictEqual(joined, "UPDATE posts SET `tags` = 'a,b' WHERE id = 1");
  });
});

describe('Migrating from 1.x: a list, a buffer, or a date throws where SET expects key = value pairs', () => {
  const values: { name: string; value: SqlValue }[] = [
    { name: 'an array', value: ['a', 'b'] },
    { name: 'a Set', value: new Set(['a', 'b']) },
    { name: 'a Buffer', value: Buffer.from([1, 2]) },
    { name: 'a Uint8Array', value: new Uint8Array([1, 2]) },
    { name: 'a Date', value: seen },
    { name: 'a Temporal value', value: Temporal.PlainDate.from('2026-01-02') },
  ];

  for (const { name, value } of values)
    it(`should throw for ${name}, which 1.x wrote as values that set no column`, () => {
      assert.throws(
        () => format('UPDATE files SET ? WHERE id = 1', [value]),
        listBufferOrDateToSet
      );
      assert.throws(
        () =>
          format('INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?', [
            value,
          ]),
        listBufferOrDateToSet
      );
    });

  it('should write the value assigned to its column, and a list of raw SQL as it is', () => {
    const assigned = format('UPDATE files SET data = ? WHERE id = 1', [
      Buffer.from([1, 2]),
    ]);
    const rawList = format('UPDATE t SET ?', [
      [raw('a = 1'), raw('b = NOW()')],
    ]);

    assert.strictEqual(
      assigned,
      "UPDATE files SET data = X'0102' WHERE id = 1"
    );
    assert.strictEqual(rawList, 'UPDATE t SET a = 1, b = NOW()');
  });
});

describe('Migrating from 1.x: an object with no toString method throws a TypeError of its own', () => {
  it('should throw a TypeError with a code that says to convert the object, where 1.x threw the runtime error, and write the converted text', () => {
    const filters = Object.create(null);
    const converted = format('SELECT * FROM t WHERE a = ?', [
      JSON.stringify(filters),
    ]);

    assert.strictEqual(converted, "SELECT * FROM t WHERE a = '{}'");
    assert.throws(() => format('SELECT * FROM t WHERE a = ?', [filters]), {
      ...noTextToWrite,
      code: 'ERR_SQL_ESCAPER_INVALID_VALUE',
    });
  });
});

describe('Migrating from 1.x: an object that passes for a built-in type throws a TypeError of its own', () => {
  it('should throw a TypeError with a code for an object tagged as a Date, where 1.x threw the runtime error, and write the Date it gives', () => {
    const tagged = {
      [Symbol.toStringTag]: 'Date',
      toJSON: () => '2026-01-02T03:04:05.000Z',
    };
    const converted = format('SELECT ?', [new Date(tagged.toJSON())], {
      timezone: 'Z',
    });

    assert.strictEqual(converted, "SELECT '2026-01-02 03:04:05.000'");
    assert.throws(() => format('SELECT ?', [tagged]), {
      ...passesFor('Date'),
      code: 'ERR_SQL_ESCAPER_INVALID_VALUE',
    });
  });
});

describe('Migrating from 1.x: a setting 1.x read leniently has a strict form that writes the same SQL', () => {
  it('should write with the timezone left out what a timezone that is not a string wrote, which now throws, even with no date to write', () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);
    const localTime = escape(date);
    const noDate = escape("it's");

    assert.strictEqual(localTime, "'2026-01-02 03:04:05.000'");
    assert.strictEqual(noDate, "'it\\'s'");
    // @ts-expect-error: testing a timezone 1.x read as local time
    assert.throws(() => escape(date, { timezone: 0 }), typeError);
    // @ts-expect-error: testing a timezone 1.x read as local time
    assert.throws(() => escape(date, { timezone: false }), typeError);
    // @ts-expect-error: testing a timezone 1.x ignored with no date to write
    assert.throws(() => escape("it's", { timezone: 120 }), typeError);
  });

  it("should write with the timezone 'Z' what a string with no offset in it, such as UTC or GMT, wrote, which now throws", () => {
    const actual = escape(seen, { timezone: 'Z' });

    assert.strictEqual(actual, "'2026-01-02 03:04:05.000'");
    assert.throws(
      () => escape(seen, { timezone: 'UTC' }),
      invalidTimezone('"UTC"')
    );
    assert.throws(
      () => escape(seen, { timezone: 'GMT' }),
      invalidTimezone('"GMT"')
    );
  });

  it('should write with the timezone left out what an empty timezone wrote, which now throws', () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);
    const actual = escape(date);

    assert.strictEqual(actual, "'2026-01-02 03:04:05.000'");
    assert.throws(() => escape(date, { timezone: '' }), invalidTimezone('""'));
  });

  it('should write with the plus sign of an offset what a space in its place wrote, which now throws', () => {
    const actual = escape(seen, { timezone: '+05:30' });

    assert.strictEqual(actual, "'2026-01-02 08:34:05.000'");
    assert.throws(
      () => escape(seen, { timezone: ' 05:30' }),
      invalidTimezone('" 05:30"')
    );
  });

  it('should write with the offset in its own form what a minute past 59 wrote, which now throws, as an offset past 23:59 does', () => {
    const actual = escape(seen, { timezone: '+06:00' });

    assert.strictEqual(actual, "'2026-01-02 09:04:05.000'");
    assert.throws(
      () => escape(seen, { timezone: '+05:60' }),
      invalidTimezone('"+05:60"')
    );
    assert.throws(
      () => escape(seen, { timezone: '+24:00' }),
      invalidTimezone('"+24:00"')
    );
  });

  it('should write local time with escape and the timezone left out, where dateToString threw in 1.x', () => {
    const actual = escape(new Date(2026, 0, 2, 3, 4, 5));

    assert.strictEqual(actual, "'2026-01-02 03:04:05.000'");
  });

  it("should write with escape and the timezone 'Z' what dateToString wrote with an empty timezone", () => {
    const actual = escape(seen, { timezone: 'Z' });

    assert.strictEqual(actual, "'2026-01-02 03:04:05.000'");
  });

  it('should escape with the SQL mode left out what a SQL mode that is not an object escaped, which now throws', () => {
    const actual = escape("it's");

    assert.strictEqual(actual, "'it\\'s'");
    assert.throws(
      // @ts-expect-error: testing a SQL mode 1.x read as the default mode
      () => escape("it's", { sqlMode: 'STRICT_TRANS_TABLES' }),
      typeError
    );
  });

  it('should convert with toPositional and the SQL mode left out what a SQL mode that is not an object converted, which now throws', () => {
    const actual = toPositional('SELECT :id', { id: 1 });

    assert.deepStrictEqual(actual, { sql: 'SELECT ?', values: [1] });
    assert.throws(
      // @ts-expect-error: testing a SQL mode 1.x read as the default mode
      () => toPositional('SELECT :id', { id: 1 }, { sqlMode: true }),
      typeError
    );
  });

  it('should read ANSI quotes set on the SQL mode itself as 1.x read an inherited one', () => {
    const actual = format('SELECT "dir\\" FROM t WHERE id = ?', [1], {
      sqlMode: { ansiQuotes: true },
    });

    assert.strictEqual(actual, 'SELECT "dir\\" FROM t WHERE id = 1');
  });

  it('should read ANSI quotes as off with false, as 1.x read a value other than true', () => {
    const actual = format('SELECT "dir\\" FROM t WHERE id = ?', [1], {
      sqlMode: { ansiQuotes: false },
    });

    assert.strictEqual(actual, 'SELECT "dir\\" FROM t WHERE id = ?');
  });

  it('should escape with only the known SQL modes what a SQL mode with other names escaped', () => {
    const actual = escape("it's", { sqlMode: noBackslashEscapes });

    assert.strictEqual(actual, "'it''s'");
  });
});

describe('Migrating from 1.x: a name stays whole, and the unsafe use qualifiedNames keeps splitting it on dots', () => {
  it('should quote each part with escapeId, or split with qualifiedNames, what escapeId split', () => {
    const parts = `${escapeId('app')}.${escapeId('users')}`;
    const qualified = escapeId('app.users', qualifiedNames);

    assert.strictEqual(parts, '`app`.`users`');
    assert.strictEqual(qualified, '`app`.`users`');
  });

  it('should quote with the options left out what escapeId quoted with a truthy forbidQualified', () => {
    const actual = escapeId('app.users');

    assert.strictEqual(actual, '`app.users`');
  });

  it('should write with ??.?? or qualifiedNames what ?? wrote for a dotted name', () => {
    const parts = format('SELECT * FROM ??.??', ['app', 'users']);
    const qualified = format('SELECT * FROM ??', ['app.users'], qualifiedNames);
    const whole = format('SELECT * FROM ??', ['app.users']);

    assert.strictEqual(parts, 'SELECT * FROM `app`.`users`');
    assert.strictEqual(qualified, 'SELECT * FROM `app`.`users`');
    assert.strictEqual(whole, 'SELECT * FROM `app.users`');
  });

  it('should write with ??.?? or qualifiedNames what a marked object wrote for a dotted key', () => {
    const marked = expand(
      { 'accounts.balance': 0 },
      { columns: ['accounts.balance'] }
    );
    const parts = format(
      'UPDATE users JOIN accounts ON accounts.id = users.id SET ??.?? = ?',
      ['accounts', 'balance', 0]
    );
    const qualified = format(joinedUpdate, [marked], qualifiedNames);
    const whole = format(joinedUpdate, [marked]);

    assert.strictEqual(parts, splitKey);
    assert.strictEqual(qualified, splitKey);
    assert.strictEqual(
      whole,
      'UPDATE users JOIN accounts ON accounts.id = users.id SET `accounts.balance` = 0'
    );
  });

  it('should write with expandObjects and qualifiedNames what an unmarked object wrote for a dotted key', () => {
    const formatted = format(
      joinedUpdate,
      [{ 'accounts.balance': 0 }],
      expandObjectsAndQualifiedNames
    );
    const escaped = escape(
      { 'accounts.balance': 0 },
      expandObjectsAndQualifiedNames
    );

    assert.strictEqual(formatted, splitKey);
    assert.strictEqual(escaped, '`accounts`.`balance` = 0');
  });

  it('should write with qualifiedNames what a marked or unmarked Map wrote for a dotted key', () => {
    const balances = new Map([['accounts.balance', 0]]);
    const marked = escape(
      expand(balances, { columns: ['accounts.balance'] }),
      qualifiedNames
    );
    const bridged = escape(balances, expandObjectsAndQualifiedNames);

    assert.strictEqual(marked, '`accounts`.`balance` = 0');
    assert.strictEqual(bridged, '`accounts`.`balance` = 0');
  });

  it('should write with escape, expand, and qualifiedNames what objectToValues wrote for a dotted key', () => {
    const value = { 'accounts.balance': 0, note: "it's" };
    const escaped = escape(
      expand(value, { columns: ['accounts.balance', 'note'] }),
      qualifiedNames
    );
    const whole = escape(
      expand(value, { columns: ['accounts.balance', 'note'] })
    );

    assert.strictEqual(escaped, "`accounts`.`balance` = 0, `note` = 'it\\'s'");
    assert.strictEqual(whole, "`accounts.balance` = 0, `note` = 'it\\'s'");
  });

  it('should throw for forbidQualified as for any unknown option', () => {
    assert.throws(
      // @ts-expect-error: testing the option 2.0 removed
      () => escapeId('app.users', { forbidQualified: true }),
      unknownOption('forbidQualified', 'unsafe')
    );
  });
});

describe('Migrating from 1.x: an identifier with no name of its own throws instead of being quoted as a name', () => {
  it('should throw for undefined bound to ?? and for a boolean given to escapeId, which 1.x quoted as their text', () => {
    assert.throws(() => format('SELECT ?? FROM users', [undefined]), noOwnName);
    assert.throws(() => escapeId(true), noOwnName);
  });

  it('should quote the text of the value as the name 1.x wrote', () => {
    // biome-ignore lint/nursery/noBaseToString: testing the name 1.x quoted for a plain object
    const object = escapeId(String({}));
    const missing = escapeId(String(undefined));

    assert.strictEqual(object, '`[object Object]`');
    assert.strictEqual(missing, '`undefined`');
  });
});

describe('Migrating from 1.x: only a value raw() created is written as SQL, and the unsafe use toSqlString keeps the method', () => {
  const point = { toSqlString: () => 'POINT(1, 2)' };

  it('should write with raw or toSqlString what an object with a toSqlString method wrote', () => {
    const wrapped = format('SELECT ?', [raw(point.toSqlString())]);
    const bridged = format('SELECT ?', [point], {
      unsafe: { toSqlString: true },
    });
    const escaped = escape(point, { unsafe: { toSqlString: true } });
    const left = format('SELECT ?', [point]);

    assert.strictEqual(wrapped, 'SELECT POINT(1, 2)');
    assert.strictEqual(bridged, 'SELECT POINT(1, 2)');
    assert.strictEqual(escaped, 'POINT(1, 2)');
    assert.strictEqual(left, "SELECT '[object Object]'");
  });

  it('should mark with expand an object with a toSqlString method, where 1.x threw', () => {
    const actual = escape(
      expand({ id: 1, toSqlString: () => 'NOW()' }, { columns: ['id'] })
    );

    assert.strictEqual(actual, '`id` = 1');
  });

  it('should take a mark built by hand around an object with a toSqlString method as a mark, expanding its keys even with every unsafe use', () => {
    const mark = {
      [Symbol.for('sql-escaper.expand')]: true,
      value: { id: 1, toSqlString: () => 'NOW()' },
    };
    const counted = isExpand(mark);
    const formatted = format('UPDATE t SET ?', [mark], {
      unsafe: { expandObjects: true, toSqlString: true, qualifiedNames: true },
    });

    assert.strictEqual(counted, true);
    assert.strictEqual(formatted, 'UPDATE t SET `id` = 1');
  });

  it('should write with raw, in a list and in a marked object given to escape, what an object with a toSqlString method wrote in arrayToList and objectToValues', () => {
    const listed = escape([raw(point.toSqlString())]);
    const assigned = escape(
      expand({ at: raw(point.toSqlString()) }, { columns: ['at'] })
    );

    assert.strictEqual(listed, 'POINT(1, 2)');
    assert.strictEqual(assigned, '`at` = POINT(1, 2)');
  });

  it('should type as Raw only a value raw() creates', () => {
    const created: Raw = raw(point.toSqlString());
    // @ts-expect-error: testing an object of the caller's own typed as Raw
    const own: Raw = point;
    const writtenCreated = escape(created);
    const writtenOwn = escape(own);

    assert.strictEqual(writtenCreated, 'POINT(1, 2)');
    assert.strictEqual(writtenOwn, "'[object Object]'");
  });

  it('should write with the unsafe use toSqlString a method that passes its SQL mode on to format, as 1.x did', () => {
    const author = {
      toSqlString: (sqlMode?: { noBackslashEscapes?: boolean }) =>
        format('SELECT id FROM users WHERE name = ?', ["it's"], { sqlMode }),
    };
    const actual = format(
      'SELECT * FROM posts WHERE author_id IN (?)',
      [author],
      { sqlMode: noBackslashEscapes, unsafe: { toSqlString: true } }
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM posts WHERE author_id IN (SELECT id FROM users WHERE name = 'it''s')"
    );
  });

  it('should write a query built for the SQL mode of the outer call and wrapped with raw, as toSqlString built it', () => {
    const sqlMode = noBackslashEscapes;
    const author = raw(
      format('SELECT id FROM users WHERE name = ?', ["it's"], { sqlMode })
    );
    const actual = format(
      'SELECT * FROM posts WHERE author_id IN (?)',
      [author],
      { sqlMode }
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM posts WHERE author_id IN (SELECT id FROM users WHERE name = 'it''s')"
    );
  });
});

describe('Migrating from 1.x: a toSqlString result that is not SQL throws instead of being written', () => {
  const sqlStrings = { unsafe: { toSqlString: true } };
  const sql = 'SELECT * FROM t WHERE a = ?';

  it('should throw for undefined, NaN, an object with no text of its own, and a Promise, which 1.x wrote as SQL', () => {
    assert.throws(
      () => format(sql, [{ toSqlString: () => undefined }], sqlStrings),
      sqlStringResultNotSql
    );
    assert.throws(
      () => format(sql, [{ toSqlString: () => Number.NaN }], sqlStrings),
      sqlStringResultNotSql
    );
    assert.throws(
      () => format(sql, [{ toSqlString: () => ({}) }], sqlStrings),
      sqlStringResultNotSql
    );
    assert.throws(
      () => format(sql, [{ toSqlString: async () => 'NOW()' }], sqlStrings),
      sqlStringResultNotSql
    );
  });

  it('should throw in raw for a result that is not a string', () => {
    const missing = { toSqlString: () => undefined };

    assert.throws(
      // @ts-expect-error: testing the result of a toSqlString that returns undefined
      () => format(sql, [raw(missing.toSqlString())]),
      sqlNotString
    );
  });

  it('should write a result that names a column, with raw or with toSqlString, as 1.x wrote it', () => {
    const column = { toSqlString: () => 'undefined' };
    const wrapped = format(sql, [raw(column.toSqlString())]);
    const bridged = format(sql, [column], sqlStrings);

    assert.strictEqual(wrapped, 'SELECT * FROM t WHERE a = undefined');
    assert.strictEqual(bridged, 'SELECT * FROM t WHERE a = undefined');
  });
});

describe('Migrating from 1.x: a driver that passes its settings on every call keeps the output of 1.x with the unsafe uses', () => {
  const sqlMode = noBackslashEscapes;
  const point = { toSqlString: () => 'POINT(1, 2)' };

  it('should write with format what format(sql, values, false, timezone, sqlMode) wrote', () => {
    const options = createOptions({
      timezone: 'Z',
      sqlMode,
      unsafe: { expandObjects: true, toSqlString: true, qualifiedNames: true },
    });
    const actual = format(
      'UPDATE ?? SET ? WHERE at = ? AND place = ?',
      ['app.users', { name: "it's" }, seen, point],
      options
    );

    assert.strictEqual(
      actual,
      "UPDATE `app`.`users` SET `name` = 'it''s' WHERE at = '2026-01-02 03:04:05.000' AND place = POINT(1, 2)"
    );
  });

  it('should write with format what format(sql, values, true, timezone, sqlMode) wrote', () => {
    const options = createOptions({
      timezone: 'Z',
      sqlMode,
      unsafe: { toSqlString: true, qualifiedNames: true },
    });
    const actual = format(
      'SELECT * FROM ?? WHERE a = ? AND place = ?',
      ['app.users', { id: 1 }, point],
      options
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM `app`.`users` WHERE a = '[object Object]' AND place = POINT(1, 2)"
    );
  });

  it('should write with escape what escape(value, false, timezone, sqlMode) wrote', () => {
    const options = createOptions({
      timezone: 'Z',
      sqlMode,
      unsafe: { toSqlString: true, qualifiedNames: true },
    });
    const text = escape("it's", options);
    const object = escape({ id: 1 }, options);
    const sqlString = escape(point, options);
    const marked = escape(
      expand({ 'app.name': "it's" }, { columns: ['app.name'] }),
      options
    );

    assert.strictEqual(text, "'it''s'");
    assert.strictEqual(object, "'[object Object]'");
    assert.strictEqual(sqlString, 'POINT(1, 2)');
    assert.strictEqual(marked, "`app`.`name` = 'it''s'");
  });

  it('should write with escapeId what escapeId(value) wrote', () => {
    const options = createOptions({ unsafe: { qualifiedNames: true } });
    const actual = escapeId('app.users', options);

    assert.strictEqual(actual, '`app`.`users`');
  });
});
