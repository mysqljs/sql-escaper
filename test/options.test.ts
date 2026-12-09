import type { EscapeIdOptions, EscapeOptions, SqlMode } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import {
  createOptions,
  escape,
  escapeId,
  expand,
  toPositional,
} from '../src/index.ts';
import { callWith } from './__utils__/callWith.ts';
import { format } from './__utils__/format.ts';
import { invalidTimezone } from './__utils__/invalidTimezone.ts';
import { notBoolean } from './__utils__/notBoolean.ts';
import { notObject } from './__utils__/notObject.ts';
import { thrownBy } from './__utils__/thrownBy.ts';
import { timezoneNotString } from './__utils__/timezoneNotString.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unknownSqlMode } from './__utils__/unknownSqlMode.ts';
import { unknownUnsafeUse } from './__utils__/unknownUnsafeUse.ts';

const escapeOptions = 'timezone, sqlMode, and unsafe';
const escapeUses = 'expandObjects, toSqlString, and qualifiedNames';
const date = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));

const nonEnumerable = (name: string, value: unknown) =>
  Object.defineProperty({}, name, { value });

const argumentAfterOptions = {
  name: 'TypeError',
  message:
    'received an argument after options: options is the last argument, and every setting goes inside it',
};

const messageOf = (thrown: unknown): string =>
  thrown instanceof TypeError ? thrown.message : '';

describe('Options: a 1.x call with positional settings throws', () => {
  const calls = [
    {
      name: 'escape given stringifyObjects',
      call: callWith(escape, { id: 1 }, true),
      error: notObject('argument options', 'boolean'),
    },
    {
      name: 'escape given stringifyObjects and a timezone',
      call: callWith(escape, date, false, 'Z'),
      error: notObject('argument options', 'boolean'),
    },
    {
      name: 'escape given a timezone after an undefined stringifyObjects',
      call: callWith(escape, date, undefined, 'Z'),
      error: argumentAfterOptions,
    },
    {
      name: 'escape given a SQL mode after undefined settings',
      call: callWith(escape, "it's", undefined, undefined, {
        noBackslashEscapes: true,
      }),
      error: argumentAfterOptions,
    },
    {
      name: 'format given stringifyObjects',
      call: callWith(format, 'UPDATE t SET ?', [{ id: 1 }], false),
      error: notObject('argument options', 'boolean'),
    },
    {
      name: 'format given stringifyObjects and no value to write',
      call: callWith(format, 'SELECT 1', [], true),
      error: notObject('argument options', 'boolean'),
    },
    {
      name: 'format given null as stringifyObjects',
      call: callWith(format, 'SELECT ?', [1], null),
      error: notObject('argument options', 'null'),
    },
    {
      name: 'format given a timezone after an undefined stringifyObjects',
      call: callWith(format, 'SELECT ?', [date], undefined, 'Z'),
      error: argumentAfterOptions,
    },
    {
      name: 'format given a SQL mode after undefined settings',
      call: callWith(format, 'SELECT ?', ["it's"], undefined, undefined, {
        noBackslashEscapes: true,
      }),
      error: argumentAfterOptions,
    },
    {
      name: 'escapeId given forbidQualified',
      call: callWith(escapeId, 'app.users', true),
      error: notObject('argument options', 'boolean'),
    },
    {
      name: 'toPositional given null as the SQL mode',
      call: callWith(toPositional, 'SELECT :id', { id: 1 }, null),
      error: notObject('argument options', 'null'),
    },
    {
      name: 'escape given a timezone where the options go',
      call: callWith(escape, date, 'Z'),
      error: notObject('argument options', 'string'),
    },
    {
      name: 'escape given a list and a timezone where the options go',
      call: callWith(escape, [date], 'Z'),
      error: notObject('argument options', 'string'),
    },
    {
      name: 'escape given an array as its options',
      call: callWith(escape, 'a', []),
      error: notObject('argument options', 'array'),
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
    { value: 0, received: 'number' },
    { value: 'true', received: 'string' },
    { value: '', received: 'string' },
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
    });

  const notTimezones = [
    { timezone: 'UTC', received: '"UTC"' },
    { timezone: 'GMT', received: '"GMT"' },
    { timezone: 'z', received: '"z"' },
    { timezone: 'LOCAL', received: '"LOCAL"' },
    { timezone: '', received: '""' },
    { timezone: ' 05:30', received: '" 05:30"' },
    { timezone: '05:30', received: '"05:30"' },
    { timezone: '+5:30', received: '"+5:30"' },
    { timezone: '+05:3', received: '"+05:3"' },
    { timezone: '+05:', received: '"+05:"' },
    { timezone: '+053', received: '"+053"' },
    { timezone: '+05-30', received: '"+05-30"' },
    { timezone: '+24:00', received: '"+24:00"' },
    { timezone: '+05:60', received: '"+05:60"' },
    { timezone: 'foo+0530bar', received: '"foo+0530bar"' },
    { timezone: '+05:30 ', received: '"+05:30 "' },
    { timezone: 'Z\n', received: '"Z\\n"' },
    { timezone: '"Z"', received: '"\\"Z\\""' },
    { timezone: '\\u2212', received: '"\\\\u2212"' },
    { timezone: '~05:00', received: '"~05:00"' },
    { timezone: 'Z\u007f', received: '"Z\\u007f"' },
    { timezone: 'Z\u0085', received: '"Z\\u0085"' },
    { timezone: '+02:00\u00a0', received: '"+02:00\\u00a0"' },
    { timezone: '+\u0660\u0665', received: '"+\\u0660\\u0665"' },
    { timezone: '\u202e00:20+', received: '"\\u202e00:20+"' },
    { timezone: 'Z\u2028', received: '"Z\\u2028"' },
    { timezone: 'Z\u2029', received: '"Z\\u2029"' },
    { timezone: '\u221202:00', received: '"\\u221202:00"' },
    { timezone: 'Z\ud835', received: '"Z\\ud835"' },
    {
      timezone: '+\ud835\udfce\ud835\udfd0',
      received: '"+\\ud835\\udfce\\ud835\\udfd0"',
    },
  ];

  for (const { timezone, received } of notTimezones)
    it(`should reject ${received} as the timezone in each call that reads it and in createOptions, even with no date to write`, () => {
      const error = invalidTimezone(received);

      assert.throws(callWith(escape, date, { timezone }), error);
      assert.throws(callWith(escape, 'a', { timezone }), error);
      assert.throws(callWith(format, 'SELECT ?', [date], { timezone }), error);
      assert.throws(callWith(createOptions, { timezone }), error);
    });

  it('should quote at most the first 32 characters of a timezone that is not one, with those outside printable ASCII as escapes', () => {
    const longest = 'x'.repeat(32);
    const cut = `${'\n'.repeat(32)}UTC`;
    const minuses = '−'.repeat(33);
    const halved = `${'x'.repeat(31)}😀`;
    const huge = 'x'.repeat(10_000_000);

    assert.throws(
      callWith(escape, date, { timezone: longest }),
      invalidTimezone(`"${longest}"`)
    );
    assert.throws(
      callWith(escape, date, { timezone: cut }),
      invalidTimezone(
        `a string of 35 characters that starts with "${'\\n'.repeat(32)}"`
      )
    );
    assert.throws(
      callWith(escape, date, { timezone: minuses }),
      invalidTimezone(
        `a string of 33 characters that starts with "${'\\u2212'.repeat(32)}"`
      )
    );
    assert.throws(
      callWith(escape, date, { timezone: halved }),
      invalidTimezone(
        `a string of 33 characters that starts with "${'x'.repeat(31)}\\ud83d"`
      )
    );
    assert.throws(
      callWith(createOptions, { timezone: huge }),
      invalidTimezone(
        `a string of 10000000 characters that starts with "${longest}"`
      )
    );
  });

  it('should write a timezone that is not one in printable ASCII only, as text that JSON reads back as it was, whatever UTF-16 code units it holds', () => {
    const start = invalidTimezone('').message;
    const units = Array.from({ length: 32 }, (_, unit) => unit);
    const timezones = Array.from({ length: 2048 }, (_, chunk) =>
      String.fromCharCode(...units.map((unit) => chunk * 32 + unit))
    );
    const messages = timezones
      .map((timezone) => thrownBy(callWith(escape, date, { timezone })))
      .map((thrown) => (thrown instanceof TypeError ? thrown.message : ''));

    assert.deepStrictEqual(
      messages.filter((message) => !/^[\x20-\x7e]+$/.test(message)),
      []
    );
    assert.deepStrictEqual(
      messages.map((message) => JSON.parse(message.slice(start.length))),
      timezones
    );
  });

  const offsetLimits = [
    {
      name: 'the latest offset',
      last: '+23:59',
      written: "'2026-01-03 03:03:05.000'",
      past: '+24:00',
      received: '"+24:00"',
    },
    {
      name: 'the earliest offset',
      last: '-23:59',
      written: "'2026-01-01 03:05:05.000'",
      past: '-24:00',
      received: '"-24:00"',
    },
    {
      name: 'the last minute of an hour',
      last: '+00:59',
      written: "'2026-01-02 04:03:05.000'",
      past: '+00:60',
      received: '"+00:60"',
    },
  ];

  for (const { name, last, written, past, received } of offsetLimits)
    it(`should write a date at ${name}, ${last}, and reject ${past}`, () => {
      const actual = escape(date, { timezone: last });

      assert.strictEqual(actual, written);
      assert.throws(
        callWith(escape, date, { timezone: past }),
        invalidTimezone(received)
      );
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
    const expanded = format('UPDATE t SET ?', [{ id: 1 }], {
      unsafe: nonEnumerable('expandObjects', true),
    });

    assert.strictEqual(inSqlMode, "'it''s'");
    assert.strictEqual(inOptions, "'it''s'");
    assert.deepStrictEqual(converted, {
      sql: 'SELECT "dir\\" FROM t WHERE id = ?',
      values: [1],
    });
    assert.strictEqual(qualified, '`app`.`users`');
    assert.strictEqual(expanded, 'UPDATE t SET `id` = 1');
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
  const unsafeValues = [true, false, undefined];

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
  });

  it('should reject a SQL mode given where the options go, as toPositional took it in 1.x, as any unknown option', () => {
    assert.throws(
      callWith(toPositional, 'SELECT :id', { id: 1 }, { ansiQuotes: true }),
      unknownOption('ansiQuotes', 'sqlMode')
    );
    assert.throws(
      callWith(format, 'SELECT ?', ["it's"], { noBackslashEscapes: true }),
      unknownOption('noBackslashEscapes', escapeOptions)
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

describe('Options: an error writes an unknown name as it is, or quoted when the name is long or holds a character outside printable ASCII', () => {
  const unknownNames: {
    name: string;
    call: (unknown: string) => () => unknown;
    asItIs: (unknown: string) => string;
    quoted: (quoted: string) => string;
  }[] = [
    {
      name: 'an unknown option',
      call: (unknown) => callWith(escape, date, { [unknown]: true }),
      asItIs: (unknown) => unknownOption(unknown, escapeOptions).message,
      quoted: (quoted) =>
        `${quoted} is not an option: the options are ${escapeOptions}`,
    },
    {
      name: 'an unknown option given to createOptions',
      call: (unknown) => callWith(createOptions, { [unknown]: true }),
      asItIs: (unknown) => unknownOption(unknown, escapeOptions).message,
      quoted: (quoted) =>
        `${quoted} is not an option: the options are ${escapeOptions}`,
    },
    {
      name: 'an unknown option of expand',
      call: (unknown) => callWith(expand, { id: 1 }, { [unknown]: true }),
      asItIs: (unknown) => unknownOption(unknown, 'columns and unsafe').message,
      quoted: (quoted) =>
        `${quoted} is not an option: the options are columns and unsafe`,
    },
    {
      name: 'an unknown SQL mode',
      call: (unknown) =>
        callWith(escape, date, { sqlMode: { [unknown]: true } }),
      asItIs: (unknown) => unknownSqlMode(unknown).message,
      quoted: (quoted) =>
        `${quoted} in sqlMode is not a SQL mode: the SQL modes are ansiQuotes and noBackslashEscapes`,
    },
    {
      name: 'an unknown unsafe use',
      call: (unknown) =>
        callWith(escape, date, { unsafe: { [unknown]: true } }),
      asItIs: (unknown) => unknownUnsafeUse(unknown, escapeUses).message,
      quoted: (quoted) =>
        `${quoted} in unsafe is not an unsafe use: the unsafe uses are ${escapeUses}`,
    },
    {
      name: 'an unknown unsafe use of expand',
      call: (unknown) =>
        callWith(expand, { id: 1 }, { unsafe: { [unknown]: true } }),
      asItIs: (unknown) => unknownUnsafeUse(unknown, 'allColumns').message,
      quoted: (quoted) =>
        `${quoted} in unsafe is not an unsafe use: the unsafe uses are allColumns`,
    },
  ];
  const writtenAsTheyAre = ['x'.repeat(32), ' "\\~'];
  const writtenQuoted = [
    {
      unknown: 'x'.repeat(33),
      quoted: `a string of 33 characters that starts with "${'x'.repeat(32)}"`,
    },
    {
      unknown: 'x'.repeat(1_000_000),
      quoted: `a string of 1000000 characters that starts with "${'x'.repeat(32)}"`,
    },
    {
      unknown: `${'x'.repeat(31)}😀`,
      quoted: `a string of 33 characters that starts with "${'x'.repeat(31)}\\ud83d"`,
    },
    { unknown: 'time\u001fzone', quoted: '"time\\u001fzone"' },
    { unknown: 'time\u007fzone', quoted: '"time\\u007fzone"' },
    { unknown: 'time\nzone', quoted: '"time\\nzone"' },
    { unknown: 'timezone\u202e', quoted: '"timezone\\u202e"' },
    { unknown: '"timezon\u00e9"', quoted: '"\\"timezon\\u00e9\\""' },
  ];
  const units = Array.from({ length: 32 }, (_, unit) => unit);
  // Every run of 32 UTF-16 code units but the two that hold only printable ASCII, from U+0020 and from U+0040
  const runsOutsidePrintableAscii = [
    0,
    ...Array.from({ length: 2045 }, (_, index) => index + 3),
  ].map((run) => String.fromCharCode(...units.map((unit) => run * 32 + unit)));

  for (const { name, call, asItIs, quoted } of unknownNames)
    it(`should write ${name} of at most 32 characters, all printable ASCII, as it is, and quote any other by its first 32 characters, with those outside printable ASCII as escapes`, () => {
      const messages = [
        ...writtenAsTheyAre,
        ...writtenQuoted.map(({ unknown }) => unknown),
      ].map((unknown) => messageOf(thrownBy(call(unknown))));

      assert.deepStrictEqual(messages, [
        ...writtenAsTheyAre.map(asItIs),
        ...writtenQuoted.map(({ quoted: shown }) => quoted(shown)),
      ]);
    });

  for (const { name, call, quoted } of unknownNames)
    it(`should write ${name} in printable ASCII only, as text that JSON reads back as it was, whatever UTF-16 code units outside printable ASCII it holds`, () => {
      const afterTheName = quoted('').length;
      const messages = runsOutsidePrintableAscii.map((unknown) =>
        messageOf(thrownBy(call(unknown)))
      );

      assert.deepStrictEqual(
        messages.filter((message) => !/^[\x20-\x7e]+$/.test(message)),
        []
      );
      assert.deepStrictEqual(
        messages.map((message) =>
          JSON.parse(message.slice(0, message.length - afterTheName))
        ),
        runsOutsidePrintableAscii
      );
    });
});

describe('Options: stringifyObjects throws as any unknown option', () => {
  for (const value of [true, false, undefined])
    it(`should throw for stringifyObjects set to ${value} in escape, format, and createOptions`, () => {
      assert.throws(
        callWith(escape, { id: 1 }, { stringifyObjects: value }),
        unknownOption('stringifyObjects', escapeOptions)
      );
      assert.throws(
        callWith(format, 'UPDATE t SET ?', [{ id: 1 }], {
          stringifyObjects: value,
        }),
        unknownOption('stringifyObjects', escapeOptions)
      );
      assert.throws(
        callWith(createOptions, { stringifyObjects: value }),
        unknownOption('stringifyObjects', escapeOptions)
      );
    });

  it('should throw for stringifyObjects that is not enumerable', () => {
    assert.throws(
      callWith(escape, { id: 1 }, nonEnumerable('stringifyObjects', true)),
      unknownOption('stringifyObjects', escapeOptions)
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

  it('should reject a timezone that is not one on every call, and read the ones around it', () => {
    const outcomes = ['+02:00', 'UTC', 'UTC', '+02:00'].map((timezone) => {
      try {
        return escape(date, { timezone });
      } catch (error) {
        return error instanceof Error ? error.message : error;
      }
    });

    assert.deepStrictEqual(outcomes, [
      "'2026-01-02 05:04:05.000'",
      invalidTimezone('"UTC"').message,
      invalidTimezone('"UTC"').message,
      "'2026-01-02 05:04:05.000'",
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
