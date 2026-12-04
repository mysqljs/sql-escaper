import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  arrayToList,
  dateToString,
  escape,
  escapeId,
  format,
  objectToValues,
  temporalToString,
  toPositional,
} from '../src/index.ts';

const seen = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const noBackslashEscapes = { noBackslashEscapes: true };
const typeError = { name: 'TypeError' };

describe('Migrating from 1.x: the settings of each call move into one options object, writing the same SQL', () => {
  it('should write with format what format(sql, values, stringifyObjects, timezone, sqlMode) wrote', () => {
    const actual = format(
      'UPDATE users SET ? WHERE id = ?',
      [{ name: "it's", seen }, 1],
      { stringifyObjects: false, timezone: 'Z', sqlMode: noBackslashEscapes }
    );

    assert.strictEqual(
      actual,
      "UPDATE users SET `name` = 'it''s', `seen` = '2026-01-02 03:04:05.000' WHERE id = 1"
    );
  });

  it('should write a value whose toSqlString passes its SQL mode on to format as before', () => {
    const author = {
      toSqlString: (sqlMode?: { noBackslashEscapes?: boolean }) =>
        format('SELECT id FROM users WHERE name = ?', ["it's"], { sqlMode }),
    };
    const actual = format(
      'SELECT * FROM posts WHERE author_id IN (?)',
      [author],
      { sqlMode: noBackslashEscapes }
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM posts WHERE author_id IN (SELECT id FROM users WHERE name = 'it''s')"
    );
  });

  it('should write with escape what escape(value, stringifyObjects, timezone, sqlMode) wrote', () => {
    const actual = escape(seen, {
      stringifyObjects: true,
      timezone: '+02:00',
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(actual, "'2026-01-02 05:04:05.000'");
  });

  it('should write with escapeId what escapeId(value, forbidQualified) wrote', () => {
    const actual = escapeId('app.users', { forbidQualified: true });

    assert.strictEqual(actual, '`app.users`');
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

  it('should write with the helpers what their timezone and sqlMode arguments wrote', () => {
    const options = { timezone: 'Z', sqlMode: noBackslashEscapes };
    const offset = { timezone: '+02:00', sqlMode: noBackslashEscapes };
    const list = arrayToList(["it's", seen], options);
    const values = objectToValues({ name: "it's", seen }, options);
    const date = dateToString(seen, offset);
    const instant = temporalToString(
      Temporal.Instant.from('2026-01-02T03:04:05Z'),
      offset
    );

    assert.strictEqual(list, "'it''s', '2026-01-02 03:04:05.000'");
    assert.strictEqual(
      values,
      "`name` = 'it''s', `seen` = '2026-01-02 03:04:05.000'"
    );
    assert.strictEqual(date, "'2026-01-02 05:04:05.000'");
    assert.strictEqual(instant, "'2026-01-02 05:04:05.000'");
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
    const quoted = names.map((name) => escapeId(name));
    const quotedList = escapeId(names);
    const escaped = values.map((value) =>
      escape(value, { stringifyObjects: true })
    );
    const escapedList = escape(values, { stringifyObjects: true });

    assert.deepStrictEqual(quoted, ['`app`.`users`', '`app`.`posts`']);
    assert.strictEqual(quotedList, '`app`.`users`, `app`.`posts`');
    assert.deepStrictEqual(escaped, ["'it\\'s'", "'[object Object]'"]);
    assert.strictEqual(escapedList, "'it\\'s', '[object Object]'");
  });
});

describe('Migrating from 1.x: a setting 1.x read leniently has a strict form that writes the same SQL', () => {
  it('should expand with stringifyObjects left out what a null stringifyObjects expanded', () => {
    const escaped = escape({ id: 1 });
    const formatted = format('UPDATE t SET ?', [{ id: 1 }]);

    assert.strictEqual(escaped, '`id` = 1');
    assert.strictEqual(formatted, 'UPDATE t SET `id` = 1');
  });

  it('should write with a false stringifyObjects what 0 or an empty string wrote', () => {
    const escaped = escape({ id: 1 }, { stringifyObjects: false });
    const formatted = format('UPDATE t SET ?', [{ id: 1 }], {
      stringifyObjects: false,
    });

    assert.strictEqual(escaped, "'[object Object]'");
    assert.strictEqual(formatted, 'UPDATE t SET `id` = 1');
  });

  it('should write with a true stringifyObjects what another truthy value wrote', () => {
    const actual = escape({ id: 1 }, { stringifyObjects: true });

    assert.strictEqual(actual, "'[object Object]'");
  });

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

  it('should write local time with dateToString and the timezone left out, where 1.x threw', () => {
    const actual = dateToString(new Date(2026, 0, 2, 3, 4, 5));

    assert.strictEqual(actual, "'2026-01-02 03:04:05.000'");
  });

  it("should write with dateToString and the timezone 'Z' what an empty timezone wrote", () => {
    const actual = dateToString(seen, { timezone: 'Z' });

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

  it('should quote with a boolean forbidQualified what a truthy or falsy value quoted', () => {
    const whole = escapeId('app.users', { forbidQualified: true });
    const qualified = escapeId('app.users');

    assert.strictEqual(whole, '`app.users`');
    assert.strictEqual(qualified, '`app`.`users`');
  });
});
