import type { SqlMode, SqlValue, TemporalValue } from '../src/index.ts';
import { Buffer } from 'node:buffer';
import { assert, describe, it } from 'poku';
import {
  arrayToList,
  dateToString,
  escape,
  expand,
  format,
  objectToValues,
  raw,
  temporalToString,
  toPositional,
} from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { notBoolean } from './__utils__/notBoolean.ts';

const noBackslashEscapes: SqlMode = { noBackslashEscapes: true };

const hostileTemporal: TemporalValue = {
  [Symbol.toStringTag]: 'Temporal.PlainDate',
  toString: () => "x\\' OR 1=1 -- ",
};

const hostilePlainDateTime: TemporalValue = {
  [Symbol.toStringTag]: 'Temporal.PlainDateTime',
  toString: () => "2024-01-01T00:00:00' OR 1=1 -- ",
};

const formatUnderNoBackslashEscapes = (sql: string, values: SqlValue[]) =>
  format(sql, values, {
    unsafe: { expandObjects: true },
    sqlMode: noBackslashEscapes,
  });

const formatSqlStringsUnderNoBackslashEscapes = (
  sql: string,
  values: SqlValue[]
) =>
  format(sql, values, {
    unsafe: { expandObjects: true, toSqlString: true },
    sqlMode: noBackslashEscapes,
  });

describe('No backslash escapes: a string reads the same whether the session honors backslashes or not', () => {
  const strings = [
    { name: 'a quote', value: "it's", expected: "'it''s'" },
    {
      name: 'a backslash',
      value: 'a\\b',
      expected: "REPLACE('a\\%b', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'a trailing backslash',
      value: 'C:\\',
      expected: "REPLACE('C:\\%', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'a backslash before a quote',
      value: "x\\' OR 1=1 -- ",
      expected: "REPLACE('x\\%'' OR 1=1 -- ', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'a backslash before a percent sign',
      value: '50\\%',
      expected: "REPLACE('50\\%%', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'a multibyte character next to a backslash',
      value: 'é\\',
      expected: "REPLACE('é\\%', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'a character outside the Basic Multilingual Plane next to a backslash',
      value: '😀\\',
      expected: "REPLACE('😀\\%', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'control characters and a double quote',
      value: '\0\b\t\n\r\x1a"',
      expected: "'\0\b\t\n\r\x1a\"'",
    },
    { name: 'no special character', value: 'plain', expected: "'plain'" },
  ];
  const writeEveryString = () =>
    strings.map(({ value }) => escape(value, { sqlMode: noBackslashEscapes }));

  for (const { name, value, expected } of strings) {
    it(`should escape ${name} in escape()`, () => {
      const actual = escape(value, {
        sqlMode: noBackslashEscapes,
      });

      assert.strictEqual(actual, expected);
    });

    it(`should escape ${name} in format()`, () => {
      const actual = formatUnderNoBackslashEscapes('SELECT ?', [value]);

      assert.strictEqual(actual, `SELECT ${expected}`);
    });
  }

  it('should write a backslash only before a percent sign, which both modes read as the same two characters', () => {
    const written = writeEveryString();

    assert.deepStrictEqual(
      written.filter((literal) => /\\(?!%)/.test(literal)),
      []
    );
  });

  it('should build text only from quoted strings, which take the collation of the connection', () => {
    const builtFromQuotedStrings =
      /^(?:'(?:[^']|'')*'|REPLACE\('(?:[^']|'')*', '\\%', LEFT\('\\%', 1\)\))$/;
    const written = writeEveryString();

    assert.deepStrictEqual(
      written.filter((literal) => !builtFromQuotedStrings.test(literal)),
      []
    );
  });
});

describe('No backslash escapes: nested values escape by the same rules', () => {
  const placements = [
    {
      name: 'an array',
      sql: 'SELECT * FROM t WHERE name IN (?)',
      values: [["it's", 'C:\\']],
      expected:
        "SELECT * FROM t WHERE name IN ('it''s', REPLACE('C:\\%', '\\%', LEFT('\\%', 1)))",
    },
    {
      name: 'a nested array',
      sql: 'INSERT INTO t (a, b) VALUES ?',
      values: [[["it's", 1]]],
      expected: "INSERT INTO t (a, b) VALUES ('it''s', 1)",
    },
    {
      name: 'a Set',
      sql: 'SELECT * FROM t WHERE name IN (?)',
      values: [new Set(["it's"])],
      expected: "SELECT * FROM t WHERE name IN ('it''s')",
    },
    {
      name: 'an object in a SET clause',
      sql: 'UPDATE t SET ?',
      values: [{ name: "it's\\" }],
      expected:
        "UPDATE t SET `name` = REPLACE('it''s\\%', '\\%', LEFT('\\%', 1))",
    },
    {
      name: 'a Map in a SET clause',
      sql: 'UPDATE t SET ?',
      values: [new Map([['name', "it's"]])],
      expected: "UPDATE t SET `name` = 'it''s'",
    },
    {
      name: 'a Set inside an array',
      sql: 'INSERT INTO t (a) VALUES ?',
      values: [[new Set(["it's"])]],
      expected: "INSERT INTO t (a) VALUES ('it''s')",
    },
    {
      name: 'a marked object',
      sql: 'SELECT * FROM t WHERE ?',
      values: [expand({ name: "it's" }, { unsafe: { allColumns: true } })],
      expected: "SELECT * FROM t WHERE `name` = 'it''s'",
    },
    {
      name: 'an object outside a SET clause',
      sql: 'SELECT * FROM t WHERE name = ?',
      values: [{ toString: () => "it's" }],
      expected: "SELECT * FROM t WHERE name = 'it''s'",
    },
  ];
  const nestedSelect = {
    toSqlString: (sqlMode?: SqlMode) =>
      format('SELECT id FROM u WHERE name = ?', ["x\\' OR 1=1 -- "], {
        unsafe: { expandObjects: true },
        sqlMode,
      }),
  };

  for (const { name, sql, values, expected } of placements)
    it(`should escape the text in ${name}`, () => {
      const actual = formatUnderNoBackslashEscapes(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should double the quotes in arrayToList()', () => {
    const actual = arrayToList(["it's"], { sqlMode: noBackslashEscapes });

    assert.strictEqual(actual, "'it''s'");
  });

  it('should double the quotes in objectToValues()', () => {
    const actual = objectToValues(
      { name: "it's" },
      { sqlMode: noBackslashEscapes }
    );

    assert.strictEqual(actual, "`name` = 'it''s'");
  });

  it('should double the quotes in an object expanded by escape()', () => {
    const actual = escape(
      { name: "it's" },
      { unsafe: { expandObjects: true }, sqlMode: noBackslashEscapes }
    );

    assert.strictEqual(actual, "`name` = 'it''s'");
  });

  it('should double the quotes in an object stringified as a string', () => {
    const actual = format('SELECT ?', [{ toString: () => "it's" }], {
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(actual, "SELECT 'it''s'");
  });

  it('should pass the mode to a nested value that builds its own query', () => {
    const actual = formatSqlStringsUnderNoBackslashEscapes(
      'SELECT * FROM t WHERE id IN (?)',
      [nestedSelect]
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM t WHERE id IN (SELECT id FROM u WHERE name = REPLACE('x\\%'' OR 1=1 -- ', '\\%', LEFT('\\%', 1)))"
    );
  });

  it('should keep a nested value from changing the mode later values receive', () => {
    const tampering = {
      toSqlString: (sqlMode?: SqlMode) => {
        if (sqlMode) Reflect.set(sqlMode, 'noBackslashEscapes', false);

        return 'NULL';
      },
    };

    formatSqlStringsUnderNoBackslashEscapes('SELECT ?', [tampering]);

    const actual = formatSqlStringsUnderNoBackslashEscapes(
      'SELECT * FROM t WHERE id IN (?)',
      [nestedSelect]
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM t WHERE id IN (SELECT id FROM u WHERE name = REPLACE('x\\%'' OR 1=1 -- ', '\\%', LEFT('\\%', 1)))"
    );
  });

  it('should write a nested query formatted under the same mode and wrapped with raw', () => {
    const nested = raw(
      format('SELECT id FROM u WHERE dir = ?', ['C:\\'], {
        sqlMode: noBackslashEscapes,
      })
    );
    const actual = formatUnderNoBackslashEscapes(
      'SELECT * FROM t WHERE id IN (?)',
      [nested]
    );

    assert.strictEqual(
      actual,
      "SELECT * FROM t WHERE id IN (SELECT id FROM u WHERE dir = REPLACE('C:\\%', '\\%', LEFT('\\%', 1)))"
    );
  });
});

describe('No backslash escapes: a query string that both modes end at the same quote keeps its values in place', () => {
  const values = [7, 'bob'];
  const literals = [
    {
      name: 'a single-quoted string that ends in two backslashes',
      sql: "SELECT 'C:\\\\' FROM t WHERE id = ? AND owner = ?",
      expected: "SELECT 'C:\\\\' FROM t WHERE id = 7 AND owner = 'bob'",
    },
    {
      name: 'a double-quoted string that ends in two backslashes',
      sql: 'SELECT "C:\\\\" FROM t WHERE id = ? AND owner = ?',
      expected: 'SELECT "C:\\\\" FROM t WHERE id = 7 AND owner = \'bob\'',
    },
    {
      name: 'a doubled quote after two backslashes',
      sql: "SELECT 'a\\\\''?' FROM t WHERE id = ? AND owner = ?",
      expected: "SELECT 'a\\\\''?' FROM t WHERE id = 7 AND owner = 'bob'",
    },
    {
      name: 'a double quote after a backslash in a single-quoted string',
      sql: "SELECT 'say \\\"hi' FROM t WHERE id = ? AND owner = ?",
      expected: "SELECT 'say \\\"hi' FROM t WHERE id = 7 AND owner = 'bob'",
    },
    {
      name: 'a backtick identifier that ends in a backslash',
      sql: 'SELECT `dir\\` FROM t WHERE id = ? AND owner = ?',
      expected: "SELECT `dir\\` FROM t WHERE id = 7 AND owner = 'bob'",
    },
    {
      name: 'a comment with a backslash before a quote',
      sql: "SELECT 1 /* it\\'s */ FROM t WHERE id = ? AND owner = ?",
      expected: "SELECT 1 /* it\\'s */ FROM t WHERE id = 7 AND owner = 'bob'",
    },
    {
      name: 'a string that ends in two backslashes between two placeholders',
      sql: "SELECT * FROM t WHERE id = ? AND path = 'C:\\\\' AND owner = ?",
      expected:
        "SELECT * FROM t WHERE id = 7 AND path = 'C:\\\\' AND owner = 'bob'",
    },
    {
      name: 'a string that ends in two backslashes after an ignored ???',
      sql: "SELECT ??? FROM t WHERE path = 'C:\\\\' AND id = ? AND owner = ?",
      expected:
        "SELECT ??? FROM t WHERE path = 'C:\\\\' AND id = 7 AND owner = 'bob'",
    },
  ];
  const setWordsInStrings = [
    {
      name: 'the first statement',
      sql: "UPDATE t SET path = 'C:\\\\' WHERE tag IN ('SET #'\n, ?)",
      expected:
        "UPDATE t SET path = 'C:\\\\' WHERE tag IN ('SET #'\n, '[object Object]')",
    },
    {
      name: 'a later statement',
      sql: "UPDATE t SET a = 1; UPDATE u SET path = 'C:\\\\' WHERE tag IN ('SET #'\n, ?)",
      expected:
        "UPDATE t SET a = 1; UPDATE u SET path = 'C:\\\\' WHERE tag IN ('SET #'\n, '[object Object]')",
    },
  ];

  for (const { name, sql, expected } of literals)
    it(`should bind the values in order after ${name}`, () => {
      const actual = formatUnderNoBackslashEscapes(sql, values);

      assert.strictEqual(actual, expected);
    });

  it('should escape an identifier placeholder after a string that ends in two backslashes', () => {
    const actual = formatUnderNoBackslashEscapes("SELECT 'C:\\\\', ?? FROM t", [
      'name',
    ]);

    assert.strictEqual(actual, "SELECT 'C:\\\\', `name` FROM t");
  });

  it('should skip a comment after a string that ends in two backslashes', () => {
    const actual = formatUnderNoBackslashEscapes(
      "SELECT 'C:\\\\' -- ?\n, ?",
      [1]
    );

    assert.strictEqual(actual, "SELECT 'C:\\\\' -- ?\n, 1");
  });

  it('should expand an object after an assigned string that ends in two backslashes', () => {
    const actual = formatUnderNoBackslashEscapes(
      "UPDATE t SET a = 'C:\\\\', ?",
      [{ b: 2 }]
    );

    assert.strictEqual(actual, "UPDATE t SET a = 'C:\\\\', `b` = 2");
  });

  for (const { name, sql, expected } of setWordsInStrings)
    it(`should keep an object inert after a SET inside a string in ${name}`, () => {
      const actual = formatUnderNoBackslashEscapes(sql, [{ admin: true }]);

      assert.strictEqual(actual, expected);
    });

  it('should leave a placeholder inside an unterminated string', () => {
    const actual = formatUnderNoBackslashEscapes("SELECT 'C:\\ ?", [1]);

    assert.strictEqual(actual, "SELECT 'C:\\ ?");
  });

  it('should read double-quoted text as an identifier with ANSI quotes too', () => {
    const actual = format(
      'SELECT "dir\\", \'C:\\\\\' FROM t WHERE id = ? AND owner = ?',
      values,
      {
        unsafe: { expandObjects: true },
        sqlMode: { ansiQuotes: true, noBackslashEscapes: true },
      }
    );

    assert.strictEqual(
      actual,
      "SELECT \"dir\\\", 'C:\\\\' FROM t WHERE id = 7 AND owner = 'bob'"
    );
  });
});

describe('No backslash escapes: a query string that the two modes end at different quotes is rejected', () => {
  const values = [7, 'bob'];
  const literals = [
    {
      name: 'a single-quoted string that ends in a backslash',
      sql: "SELECT 'C:\\' FROM t WHERE id = ? AND owner = ?",
      position: 11,
    },
    {
      name: 'a double-quoted string that ends in a backslash',
      sql: 'SELECT "C:\\" FROM t WHERE id = ? AND owner = ?',
      position: 11,
    },
    {
      name: 'a doubled quote after a backslash',
      sql: "SELECT 'a\\''b' FROM t WHERE id = ? AND owner = ?",
      position: 10,
    },
    {
      name: 'a quote after three backslashes',
      sql: "SELECT 'C:\\\\\\' FROM t WHERE id = ? AND owner = ?",
      position: 13,
    },
    {
      name: 'a string between two placeholders',
      sql: "SELECT * FROM t WHERE id = ? AND path = 'C:\\' AND owner = ?",
      position: 44,
    },
    {
      name: 'a string after an ignored ???',
      sql: "SELECT ??? FROM t WHERE path = 'C:\\' AND id = ? AND owner = ?",
      position: 35,
    },
    {
      name: 'a string after the last placeholder',
      sql: "SELECT * FROM t WHERE id = ? AND owner = ? AND path = 'C:\\'",
      position: 58,
    },
    {
      name: 'a string after a placeholder left without a value',
      sql: "SELECT * FROM t WHERE id = ? AND owner = ? AND tag = ? AND path = 'C:\\'",
      position: 70,
    },
    {
      name: 'a string that decides where a MariaDB comment ends',
      sql: "SELECT /*M! 'C:\\' ' */* FROM t WHERE id = ? AND owner = ?",
      position: 16,
    },
  ];
  const ambiguousQuery = "SELECT 'C:\\' AS path, ? AS label";
  const valuesToWrite: { name: string; given: SqlValue | SqlValue[] }[] = [
    { name: 'an undefined value', given: [undefined] },
    { name: 'a sparse array', given: new Array<SqlValue>(1) },
    { name: 'a value outside an array', given: 'label' },
  ];

  for (const { name, sql, position } of literals)
    it(`should reject ${name}`, () => {
      assert.throws(
        () => formatUnderNoBackslashEscapes(sql, values),
        ambiguousQuoteAt(position)
      );
    });

  for (const { name, given } of valuesToWrite)
    it(`should reject the query given ${name}`, () => {
      assert.throws(
        () =>
          format(ambiguousQuery, given, {
            unsafe: { expandObjects: true },
            sqlMode: noBackslashEscapes,
          }),
        ambiguousQuoteAt(11)
      );
    });

  it('should leave the query as written given an empty array of values', () => {
    const actual = formatUnderNoBackslashEscapes(ambiguousQuery, []);

    assert.strictEqual(actual, "SELECT 'C:\\' AS path, ? AS label");
  });

  it('should keep reading a backslash before a quote as an escape when the mode is off', () => {
    const actual = format("SELECT 'it\\'s' FROM t WHERE id = ?", [7]);

    assert.strictEqual(actual, "SELECT 'it\\'s' FROM t WHERE id = 7");
  });
});

describe('No backslash escapes: every kind of value', () => {
  const kinds = [
    { name: 'a number', value: 5, expected: '5' },
    { name: 'a boolean', value: true, expected: 'true' },
    { name: 'null', value: null, expected: 'NULL' },
    { name: 'a Buffer', value: Buffer.from([0x27, 0x5c]), expected: "X'275c'" },
    {
      name: 'a Date',
      value: new Date(Date.UTC(2012, 4, 7, 11, 42, 3, 2)),
      expected: "'2012-05-07 11:42:03.002'",
    },
    {
      name: 'a value tagged as Temporal',
      value: hostileTemporal,
      expected: "REPLACE('x\\%'' OR 1=1 -- ', '\\%', LEFT('\\%', 1))",
    },
    { name: 'a raw value', value: raw("'a\\'"), expected: "'a\\'" },
    {
      name: 'a value tagged as Temporal.PlainDateTime',
      value: hostilePlainDateTime,
      expected: "'2024-01-01 00:00:00'' OR 1=1 -- '",
    },
    {
      name: 'a marked object',
      value: expand({ name: "it's" }, { unsafe: { allColumns: true } }),
      expected: "`name` = 'it''s'",
    },
  ];

  for (const { name, value, expected } of kinds)
    it(`should escape ${name}`, () => {
      const actual = escape(value, {
        timezone: 'Z',
        sqlMode: noBackslashEscapes,
      });

      assert.strictEqual(actual, expected);
    });

  it('should escape the text in dateToString() and temporalToString()', () => {
    const date = dateToString(new Date(0), {
      timezone: 'Z',
      sqlMode: noBackslashEscapes,
    });
    const temporal = temporalToString(hostileTemporal, {
      timezone: 'Z',
      sqlMode: noBackslashEscapes,
    });

    assert.strictEqual(date, "'1970-01-01 00:00:00.000'");
    assert.strictEqual(
      temporal,
      "REPLACE('x\\%'' OR 1=1 -- ', '\\%', LEFT('\\%', 1))"
    );
  });

  it('should double the quotes in a value of an unrecognized type', () => {
    const values: SqlValue[] = [];

    Reflect.set(values, 0, Symbol("it's"));

    const actual = formatUnderNoBackslashEscapes('SELECT ?', values);

    assert.strictEqual(actual, "SELECT 'Symbol(it''s)'");
  });
});

describe('No backslash escapes: the option is a boolean of its own', () => {
  const invalid: { flag: unknown; received: string }[] = [
    { flag: 512, received: 'number' },
    { flag: 1, received: 'number' },
    { flag: 'true', received: 'string' },
    { flag: null, received: 'null' },
  ];

  for (const { flag, received } of invalid)
    it(`should reject ${JSON.stringify(flag)}, naming the type it received`, () => {
      const sqlMode: SqlMode = {};

      Reflect.set(sqlMode, 'noBackslashEscapes', flag);

      assert.throws(
        () => escape("it's", { sqlMode }),
        notBoolean('sqlMode.noBackslashEscapes', received)
      );
      assert.throws(
        () =>
          format('SELECT ?', ["it's"], {
            unsafe: { expandObjects: true },
            sqlMode,
          }),
        notBoolean('sqlMode.noBackslashEscapes', received)
      );
    });

  for (const { flag } of invalid)
    it(`should ignore ${JSON.stringify(flag)} given an empty array of values`, () => {
      const sqlMode: SqlMode = {};

      Reflect.set(sqlMode, 'noBackslashEscapes', flag);

      const actual = format('SELECT ?', [], {
        unsafe: { expandObjects: true },
        sqlMode,
      });

      assert.strictEqual(actual, 'SELECT ?');
    });

  it('should ignore an inherited flag', () => {
    const sqlMode: SqlMode = Object.create({ noBackslashEscapes: true });
    const actual = escape("it's", { sqlMode });

    assert.strictEqual(actual, "'it\\'s'");
  });

  it('should treat an undefined flag as off', () => {
    const actual = escape("it's", {
      sqlMode: {
        noBackslashEscapes: undefined,
      },
    });

    assert.strictEqual(actual, "'it\\'s'");
  });

  it('should treat a false flag as off', () => {
    const actual = escape("it's C:\\", {
      sqlMode: {
        noBackslashEscapes: false,
      },
    });

    assert.strictEqual(actual, "'it\\'s C:\\\\'");
  });

  it('should reject a mode that is not a boolean in toPositional, given a query with a placeholder', () => {
    const values = { id: 7 };

    assert.throws(
      () =>
        toPositional('SELECT :id', values, {
          // @ts-expect-error: testing a mode that is not a boolean
          sqlMode: { noBackslashEscapes: 'yes' },
        }),
      notBoolean('sqlMode.noBackslashEscapes', 'string')
    );
  });

  it('should ignore a mode that is not a boolean in toPositional, given a query with no question mark or colon', () => {
    const invalidMode = { noBackslashEscapes: 'yes' };
    const actual = toPositional('SELECT 1', undefined, {
      // @ts-expect-error: testing a mode that is not a boolean
      sqlMode: invalidMode,
    });

    assert.deepStrictEqual(actual, { sql: 'SELECT 1', values: [] });
  });
});
