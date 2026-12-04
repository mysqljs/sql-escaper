import type { EscapeIdOptions, EscapeOptions, SqlMode } from '../src/index.ts';
import { Temporal } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  arrayToList,
  createOptions,
  dateToString,
  escape,
  escapeId,
  expand,
  format,
  objectToValues,
  temporalToString,
  toPositional,
} from '../src/index.ts';
import { callWith } from './__utils__/callWith.ts';
import { migrationGuide } from './__utils__/migrationGuide.ts';
import { notBoolean } from './__utils__/notBoolean.ts';
import { notObject } from './__utils__/notObject.ts';
import { sqlModeGivenAsOption } from './__utils__/sqlModeGivenAsOption.ts';
import { stringifyObjectsRemoved } from './__utils__/stringifyObjectsRemoved.ts';
import { timezoneNotString } from './__utils__/timezoneNotString.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unknownSqlMode } from './__utils__/unknownSqlMode.ts';
import { unknownUnsafeUse } from './__utils__/unknownUnsafeUse.ts';

const escapeExample = "{ timezone: 'Z' }";
const toPositionalExample = '{ sqlMode: { noBackslashEscapes: true } }';
const escapeOptions = 'timezone, sqlMode, and unsafe';
const escapeUses = 'expandObjects, toSqlString, and qualifiedNames';
const date = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));

const nonEnumerable = (name: string, value: unknown) =>
  Object.defineProperty({}, name, { value });

const notOptionsObject = (received: string, example: string) => ({
  name: 'TypeError',
  message: `argument options must be an object, received ${received}: pass the settings in one object, such as ${example}, instead of positional arguments, as the migration guide shows: ${migrationGuide}`,
});

const argumentAfterOptions = (example: string) => ({
  name: 'TypeError',
  message: `received an argument after options: pass the settings in one object, such as ${example}, instead of positional arguments, as the migration guide shows: ${migrationGuide}`,
});

describe('Options: a 1.x call with positional settings throws, pointing to the migration guide', () => {
  const calls = [
    {
      name: 'escape given stringifyObjects',
      call: callWith(escape, { id: 1 }, true),
      error: notOptionsObject('boolean', escapeExample),
    },
    {
      name: 'escape given stringifyObjects and a timezone',
      call: callWith(escape, date, false, 'Z'),
      error: notOptionsObject('boolean', escapeExample),
    },
    {
      name: 'escape given a timezone after an undefined stringifyObjects',
      call: callWith(escape, date, undefined, 'Z'),
      error: argumentAfterOptions(escapeExample),
    },
    {
      name: 'escape given a SQL mode after undefined settings',
      call: callWith(escape, "it's", undefined, undefined, {
        noBackslashEscapes: true,
      }),
      error: argumentAfterOptions(escapeExample),
    },
    {
      name: 'format given stringifyObjects',
      call: callWith(format, 'UPDATE t SET ?', [{ id: 1 }], false),
      error: notOptionsObject('boolean', escapeExample),
    },
    {
      name: 'format given stringifyObjects and no value to write',
      call: callWith(format, 'SELECT 1', [], true),
      error: notOptionsObject('boolean', escapeExample),
    },
    {
      name: 'format given null as stringifyObjects',
      call: callWith(format, 'SELECT ?', [1], null),
      error: notOptionsObject('null', escapeExample),
    },
    {
      name: 'format given a timezone after an undefined stringifyObjects',
      call: callWith(format, 'SELECT ?', [date], undefined, 'Z'),
      error: argumentAfterOptions(escapeExample),
    },
    {
      name: 'format given a SQL mode after undefined settings',
      call: callWith(format, 'SELECT ?', ["it's"], undefined, undefined, {
        noBackslashEscapes: true,
      }),
      error: argumentAfterOptions(escapeExample),
    },
    {
      name: 'escapeId given forbidQualified, without suggesting an unsafe use',
      call: callWith(escapeId, 'app.users', true),
      error: {
        name: 'TypeError',
        message: `argument options must be an object, received boolean: pass the settings in one object instead of positional arguments, as the migration guide shows: ${migrationGuide}`,
      },
    },
    {
      name: 'toPositional given null as the SQL mode',
      call: callWith(toPositional, 'SELECT :id', { id: 1 }, null),
      error: notOptionsObject('null', toPositionalExample),
    },
    {
      name: 'arrayToList given a timezone',
      call: callWith(arrayToList, [date], 'Z'),
      error: notOptionsObject('string', escapeExample),
    },
    {
      name: 'objectToValues given a SQL mode after an undefined timezone',
      call: callWith(objectToValues, { name: "it's" }, undefined, {
        noBackslashEscapes: true,
      }),
      error: argumentAfterOptions(escapeExample),
    },
    {
      name: 'dateToString given a timezone',
      call: callWith(dateToString, date, 'Z'),
      error: notOptionsObject('string', escapeExample),
    },
    {
      name: 'temporalToString given a timezone',
      call: callWith(
        temporalToString,
        Temporal.Instant.from('2026-01-02T03:04:05Z'),
        'Z'
      ),
      error: notOptionsObject('string', escapeExample),
    },
    {
      name: 'escape given an array as its options',
      call: callWith(escape, 'a', []),
      error: notOptionsObject('array', escapeExample),
    },
  ];

  for (const { name, call, error } of calls)
    it(`should throw for ${name}`, () => {
      assert.throws(call, error);
    });
});

describe('Options: each setting is read strictly', () => {
  const notBooleans = [
    { value: 1, received: 'number' },
    { value: 'true', received: 'string' },
    { value: null, received: 'null' },
  ];

  for (const { value, received } of notBooleans)
    it(`should reject ${JSON.stringify(value)} as a boolean setting, naming the type it received`, () => {
      assert.throws(
        callWith(escape, { id: 1 }, { unsafe: { expandObjects: value } }),
        notBoolean('unsafe.expandObjects', received)
      );
      assert.throws(
        callWith(format, 'UPDATE t SET ?', [{ id: 1 }], {
          unsafe: { expandObjects: value },
        }),
        notBoolean('unsafe.expandObjects', received)
      );
      assert.throws(
        callWith(format, 'SELECT "a" FROM t WHERE id = ?', [1], {
          sqlMode: { ansiQuotes: value },
        }),
        notBoolean('sqlMode.ansiQuotes', received)
      );
      assert.throws(
        callWith(
          toPositional,
          'SELECT :id',
          { id: 1 },
          {
            sqlMode: { ansiQuotes: value },
          }
        ),
        notBoolean('sqlMode.ansiQuotes', received)
      );
      assert.throws(
        callWith(escapeId, 'app.users', { unsafe: { qualifiedNames: value } }),
        notBoolean('unsafe.qualifiedNames', received)
      );
      assert.throws(
        callWith(format, 'SELECT ?? FROM t', ['app.users'], {
          unsafe: { qualifiedNames: value },
        }),
        notBoolean('unsafe.qualifiedNames', received)
      );
      assert.throws(
        callWith(escape, expand({ 't.a': 1 }, { columns: ['t.a'] }), {
          unsafe: { qualifiedNames: value },
        }),
        notBoolean('unsafe.qualifiedNames', received)
      );
      assert.throws(
        callWith(
          escape,
          { toSqlString: () => 'NOW()' },
          {
            unsafe: { toSqlString: value },
          }
        ),
        notBoolean('unsafe.toSqlString', received)
      );
      assert.throws(
        callWith(format, 'SELECT ?', [{ toSqlString: () => 'NOW()' }], {
          unsafe: { toSqlString: value },
        }),
        notBoolean('unsafe.toSqlString', received)
      );
    });

  const notStrings = [
    { value: 2, received: 'number' },
    { value: null, received: 'null' },
    { value: new Date(0), received: 'object' },
  ];

  for (const { value, received } of notStrings)
    it(`should reject ${JSON.stringify(value)} as the timezone, even with no date to write`, () => {
      const error = timezoneNotString(received);

      assert.throws(callWith(escape, 'a', { timezone: value }), error);
      assert.throws(
        callWith(format, 'SELECT ?', ['a'], { timezone: value }),
        error
      );
      assert.throws(callWith(arrayToList, ['a'], { timezone: value }), error);
    });

  const notObjects = [
    { value: true, received: 'boolean' },
    { value: 'NO_BACKSLASH_ESCAPES', received: 'string' },
    { value: null, received: 'null' },
    { value: ['noBackslashEscapes'], received: 'array' },
  ];

  for (const { value, received } of notObjects)
    it(`should reject ${JSON.stringify(value)} as the SQL mode or the unsafe uses`, () => {
      assert.throws(
        callWith(escape, "it's", { sqlMode: value }),
        notObject('sqlMode', received)
      );
      assert.throws(
        callWith(toPositional, 'SELECT :id', { id: 1 }, { sqlMode: value }),
        notObject('sqlMode', received)
      );
      assert.throws(
        callWith(format, 'SELECT ?', ['a'], { unsafe: value }),
        notObject('unsafe', received)
      );
    });

  it('should ignore inherited settings', () => {
    const inheritedUnsafe: EscapeOptions = Object.create({
      unsafe: { expandObjects: true },
    });
    const inheritedUnsafeUse: EscapeOptions = {
      unsafe: Object.create({ expandObjects: true }),
    };
    const inheritedTimezone: EscapeOptions = Object.create({
      timezone: '+02:00',
    });
    const inheritedAnsiQuotes: SqlMode = Object.create({ ansiQuotes: true });
    const inheritedQualified: EscapeIdOptions = Object.create({
      unsafe: { qualifiedNames: true },
    });
    const inheritedQualifiedUse: EscapeIdOptions = {
      unsafe: Object.create({ qualifiedNames: true }),
    };
    const inheritedSqlStringUse: EscapeOptions = {
      unsafe: Object.create({ toSqlString: true }),
    };
    const stringified = escape({ id: 1 }, inheritedUnsafe);
    const stringifiedUse = escape({ id: 1 }, inheritedUnsafeUse);
    const timezone = escape(new Date(2026, 0, 2, 3, 4, 5), inheritedTimezone);
    const ansiQuotes = format('SELECT "dir\\" FROM t WHERE id = ?', [1], {
      sqlMode: inheritedAnsiQuotes,
    });
    const whole = escapeId('app.users', inheritedQualified);
    const wholeUse = escapeId('app.users', inheritedQualifiedUse);
    const sqlStringUse = escape(
      { toSqlString: () => 'NOW()' },
      inheritedSqlStringUse
    );

    assert.strictEqual(stringified, "'[object Object]'");
    assert.strictEqual(stringifiedUse, "'[object Object]'");
    assert.strictEqual(timezone, "'2026-01-02 03:04:05.000'");
    assert.strictEqual(ansiQuotes, 'SELECT "dir\\" FROM t WHERE id = ?');
    assert.strictEqual(whole, '`app.users`');
    assert.strictEqual(wholeUse, '`app.users`');
    assert.strictEqual(sqlStringUse, "'[object Object]'");
  });

  it('should read a setting that is not enumerable as one that is', () => {
    const inSqlMode = escape("it's", {
      sqlMode: nonEnumerable('noBackslashEscapes', true),
    });
    const inOptions = escape(
      "it's",
      nonEnumerable('sqlMode', { noBackslashEscapes: true })
    );
    const converted = toPositional(
      'SELECT "dir\\" FROM t WHERE id = :id',
      { id: 1 },
      { sqlMode: nonEnumerable('ansiQuotes', true) }
    );
    const qualified = escapeId('app.users', {
      unsafe: nonEnumerable('qualifiedNames', true),
    });

    assert.strictEqual(inSqlMode, "'it''s'");
    assert.strictEqual(inOptions, "'it''s'");
    assert.deepStrictEqual(converted, {
      sql: 'SELECT "dir\\" FROM t WHERE id = ?',
      values: [1],
    });
    assert.strictEqual(qualified, '`app`.`users`');
    assert.throws(
      callWith(escape, "it's", {
        sqlMode: nonEnumerable('noBackslashEscapes', 'yes'),
      }),
      notBoolean('sqlMode.noBackslashEscapes', 'string')
    );
  });

  it('should read a setting set to undefined as left out', () => {
    const options: EscapeOptions = {
      timezone: undefined,
      sqlMode: { ansiQuotes: undefined, noBackslashEscapes: undefined },
      unsafe: { expandObjects: true },
    };
    const actual = format(
      'UPDATE t SET ? WHERE note = ?',
      [{ at: new Date(2026, 0, 2, 3, 4, 5) }, "it's"],
      { unsafe: { expandObjects: true } }
    );
    const withOptions = format(
      'UPDATE t SET ? WHERE note = ?',
      [{ at: new Date(2026, 0, 2, 3, 4, 5) }, "it's"],
      options
    );
    const unsafeUndefined = escape({ id: 1 }, { unsafe: undefined });
    const expandObjectsUndefined = escape(
      { id: 1 },
      { unsafe: { expandObjects: undefined } }
    );

    assert.strictEqual(
      actual,
      "UPDATE t SET `at` = '2026-01-02 03:04:05.000' WHERE note = 'it\\'s'"
    );
    assert.strictEqual(withOptions, actual);
    assert.strictEqual(unsafeUndefined, "'[object Object]'");
    assert.strictEqual(expandObjectsUndefined, "'[object Object]'");
  });
});

describe('Options: an unknown name throws instead of being ignored', () => {
  it('should reject an unknown option, listing the options the function takes', () => {
    assert.throws(
      callWith(escape, date, { timezon: 'Z' }),
      unknownOption('timezon', escapeOptions)
    );
    assert.throws(
      callWith(format, 'SELECT ?', [date], { tz: 'Z' }),
      unknownOption('tz', escapeOptions)
    );
    assert.throws(
      callWith(escapeId, 'app.users', { qualified: false }),
      unknownOption('qualified', 'unsafe')
    );
    assert.throws(
      callWith(toPositional, 'SELECT :id', { id: 1 }, { timezone: 'Z' }),
      unknownOption('timezone', 'sqlMode')
    );
    assert.throws(
      callWith(arrayToList, [date], { stringifyObjects: true }),
      unknownOption('stringifyObjects', 'timezone and sqlMode')
    );
  });

  it('should reject a SQL mode given where the options go, as toPositional took it in 1.x, pointing to the migration guide', () => {
    assert.throws(
      callWith(toPositional, 'SELECT :id', { id: 1 }, { ansiQuotes: true }),
      sqlModeGivenAsOption('ansiQuotes')
    );
    assert.throws(
      callWith(format, 'SELECT ?', ["it's"], { noBackslashEscapes: true }),
      sqlModeGivenAsOption('noBackslashEscapes')
    );
    assert.throws(
      callWith(escapeId, 'app.users', { noBackslashEscapes: true }),
      unknownOption('noBackslashEscapes', 'unsafe')
    );
  });

  it('should reject an unknown name that is not enumerable', () => {
    assert.throws(
      callWith(escape, date, nonEnumerable('timezon', 'Z')),
      unknownOption('timezon', escapeOptions)
    );
    assert.throws(
      callWith(escapeId, 'app.users', nonEnumerable('qualified', false)),
      unknownOption('qualified', 'unsafe')
    );
    assert.throws(
      callWith(escape, "it's", {
        sqlMode: nonEnumerable('noBackslashEscape', true),
      }),
      unknownSqlMode('noBackslashEscape')
    );
    assert.throws(
      callWith(format, 'UPDATE t SET ?', [{ id: 1 }], {
        unsafe: nonEnumerable('expandObject', true),
      }),
      unknownUnsafeUse('expandObject', escapeUses)
    );
  });

  it('should reject an unknown SQL mode', () => {
    assert.throws(
      callWith(escape, "it's", { sqlMode: { noBackslashEscape: true } }),
      unknownSqlMode('noBackslashEscape')
    );
  });

  const unsafeValues = [true, false, undefined];

  for (const value of unsafeValues)
    it(`should reject a name inside unsafe that escape and format do not take, even set to ${value}`, () => {
      assert.throws(
        callWith(escape, { id: 1 }, { unsafe: { allColumns: value } }),
        unknownUnsafeUse('allColumns', escapeUses)
      );
      assert.throws(
        callWith(format, 'UPDATE t SET ?', [{ id: 1 }], {
          unsafe: { allColumns: value },
        }),
        unknownUnsafeUse('allColumns', escapeUses)
      );
    });

  for (const value of unsafeValues)
    it(`should reject an unsafe use that escapeId does not take, even set to ${value}`, () => {
      assert.throws(
        callWith(escapeId, 'app.users', { unsafe: { toSqlString: value } }),
        unknownUnsafeUse('toSqlString', 'qualifiedNames')
      );
      assert.throws(
        callWith(escapeId, 'app.users', { unsafe: { expandObjects: value } }),
        unknownUnsafeUse('expandObjects', 'qualifiedNames')
      );
    });

  for (const value of unsafeValues)
    it(`should reject forbidQualified as an unknown option, even set to ${value}`, () => {
      assert.throws(
        callWith(escapeId, 'app.users', { forbidQualified: value }),
        unknownOption('forbidQualified', 'unsafe')
      );
      assert.throws(
        callWith(format, 'SELECT ?? FROM t', ['app.users'], {
          forbidQualified: value,
        }),
        unknownOption('forbidQualified', escapeOptions)
      );
      assert.throws(
        callWith(createOptions, { forbidQualified: value }),
        unknownOption('forbidQualified', escapeOptions)
      );
    });

  it('should write with an empty unsafe what it writes without options', () => {
    const actual = format('SELECT * FROM t WHERE a = ? AND b = ?', [
      { id: 1 },
      "it's",
    ]);
    const withEmptyUnsafe = format(
      'SELECT * FROM t WHERE a = ? AND b = ?',
      [{ id: 1 }, "it's"],
      { unsafe: {} }
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM t WHERE a = '[object Object]' AND b = 'it\\'s'"
    );
    assert.strictEqual(withEmptyUnsafe, actual);
  });
});

describe('Options: stringifyObjects throws, saying what replaces it and pointing to the migration guide', () => {
  for (const value of [true, false, undefined])
    it(`should throw for stringifyObjects set to ${value} in escape, format, and createOptions`, () => {
      assert.throws(
        callWith(escape, { id: 1 }, { stringifyObjects: value }),
        stringifyObjectsRemoved
      );
      assert.throws(
        callWith(format, 'UPDATE t SET ?', [{ id: 1 }], {
          stringifyObjects: value,
        }),
        stringifyObjectsRemoved
      );
      assert.throws(
        callWith(createOptions, { stringifyObjects: value }),
        stringifyObjectsRemoved
      );
    });

  it('should throw for stringifyObjects that is not enumerable', () => {
    assert.throws(
      callWith(escape, { id: 1 }, nonEnumerable('stringifyObjects', true)),
      stringifyObjectsRemoved
    );
  });

  it('should list the options of a function that never took stringifyObjects', () => {
    assert.throws(
      callWith(escapeId, 'app.users', { stringifyObjects: true }),
      unknownOption('stringifyObjects', 'unsafe')
    );
    assert.throws(
      callWith(
        toPositional,
        'SELECT :id',
        { id: 1 },
        { stringifyObjects: true }
      ),
      unknownOption('stringifyObjects', 'sqlMode')
    );
    assert.throws(
      callWith(expand, { id: 1 }, { stringifyObjects: true }),
      unknownOption('stringifyObjects', 'columns and unsafe')
    );
  });

  it('should return a query with no value to write as written, without reading stringifyObjects', () => {
    const actual = callWith(format, 'SELECT 1', [], {
      stringifyObjects: true,
    })();

    assert.strictEqual(actual, 'SELECT 1');
  });
});

describe('Options: each call reads the options as they are when it runs', () => {
  it('should follow a SQL mode changed on the same object between calls', () => {
    const sqlMode: SqlMode = { noBackslashEscapes: false };
    const options: EscapeOptions = { sqlMode };
    const before = escape("it's", options);
    const formattedBefore = format('SELECT ?', ["it's"], options);

    sqlMode.noBackslashEscapes = true;

    const after = escape("it's", options);
    const formattedAfter = format('SELECT ?', ["it's"], options);

    options.sqlMode = { noBackslashEscapes: false };

    const replaced = escape("it's", options);

    Reflect.deleteProperty(options, 'sqlMode');

    const removed = escape("it's", options);

    assert.strictEqual(before, "'it\\'s'");
    assert.strictEqual(formattedBefore, "SELECT 'it\\'s'");
    assert.strictEqual(after, "'it''s'");
    assert.strictEqual(formattedAfter, "SELECT 'it''s'");
    assert.strictEqual(replaced, "'it\\'s'");
    assert.strictEqual(removed, "'it\\'s'");
  });

  it('should follow a SQL mode changed on the same object between toPositional calls', () => {
    const options = { sqlMode: { ansiQuotes: false } };
    const sql = 'SELECT "dir\\" FROM t WHERE id = :id';
    const before = toPositional(sql, { id: 1 }, options);

    options.sqlMode.ansiQuotes = true;

    const after = toPositional(sql, { id: 1 }, options);

    assert.deepStrictEqual(before, { sql, values: [] });
    assert.deepStrictEqual(after, {
      sql: 'SELECT "dir\\" FROM t WHERE id = ?',
      values: [1],
    });
  });

  it('should follow a timezone changed on the same object between calls', () => {
    const options: EscapeOptions = { timezone: 'Z' };
    const written: string[] = [];

    for (const timezone of ['Z', '+02:00', 'Z', '-05:30', '-05:30', 'Z']) {
      options.timezone = timezone;
      written.push(escape(date, options));
    }

    assert.deepStrictEqual(written, [
      "'2026-01-02 03:04:05.000'",
      "'2026-01-02 05:04:05.000'",
      "'2026-01-02 03:04:05.000'",
      "'2026-01-01 21:34:05.000'",
      "'2026-01-01 21:34:05.000'",
      "'2026-01-02 03:04:05.000'",
    ]);
  });

  it('should follow expandObjects and qualifiedNames changed on the same object between calls', () => {
    const options: EscapeOptions = { unsafe: { expandObjects: true } };
    const identifierOptions: EscapeIdOptions = {
      unsafe: { qualifiedNames: true },
    };
    const expanded = escape({ id: 1 }, options);
    const qualified = escapeId('app.users', identifierOptions);

    options.unsafe = { expandObjects: false };
    identifierOptions.unsafe = { qualifiedNames: false };

    const stringified = escape({ id: 1 }, options);
    const whole = escapeId('app.users', identifierOptions);

    assert.strictEqual(expanded, '`id` = 1');
    assert.strictEqual(qualified, '`app`.`users`');
    assert.strictEqual(stringified, "'[object Object]'");
    assert.strictEqual(whole, '`app.users`');
  });

  it('should read a getter of a frozen object again on each call', () => {
    let noBackslashEscapes = false;
    const options: EscapeOptions = Object.freeze({
      get sqlMode() {
        return { noBackslashEscapes };
      },
    });
    const before = escape("it's", options);

    noBackslashEscapes = true;

    const after = escape("it's", options);

    assert.strictEqual(before, "'it\\'s'");
    assert.strictEqual(after, "'it''s'");
  });
});
