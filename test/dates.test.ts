import vm from 'node:vm';
import { assert, describe, it } from 'poku';
import { escape, expand, format, raw } from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { joinedCommentAt } from './__utils__/joinedCommentAt.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';

const makeDate = () => new Date(Date.UTC(2026, 10, 29, 10, 20, 30, 4));

const dates = [
  { name: 'a Date', make: makeDate },
  {
    name: 'a Date from another realm',
    make: (): Date =>
      vm.runInNewContext('new Date(Date.UTC(2026, 10, 29, 10, 20, 30, 4))'),
  },
  { name: 'an invalid Date', make: () => new Date(Number.NaN) },
];

describe('Dates: refused where format expects an assignment list', () => {
  const assignmentLists = [
    { name: 'an UPDATE SET clause', sql: 'UPDATE t SET ? WHERE id = 1' },
    { name: 'an INSERT SET clause', sql: 'INSERT INTO t SET ?' },
    { name: 'a lowercase SET clause', sql: 'update t set ?' },
    {
      name: 'a SET clause after another assignment',
      sql: 'UPDATE t SET a = 1, ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause split across lines',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY\nUPDATE ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause split by a form feed',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY\fUPDATE ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause split by a vertical tab',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY\vUPDATE ?',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause after another assignment',
      sql: 'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE a = 1, ?',
    },
    { name: 'a session SET statement', sql: 'SET ?' },
  ];

  for (const { name: list, sql } of assignmentLists)
    for (const { name, make } of dates)
      it(`should refuse ${name} in ${list}, where it has no column to set`, () => {
        assert.throws(() => format(sql, [make()]), listBufferOrDateToSet);
        assert.throws(
          () => format(sql, [make()], { stringifyObjects: false }),
          listBufferOrDateToSet
        );
        assert.throws(
          () => format(sql, [make()], { stringifyObjects: true }),
          listBufferOrDateToSet
        );
      });
});

describe('Dates: written as a value everywhere else', () => {
  const valuePositions = [
    {
      name: 'after = in a SET clause',
      sql: 'UPDATE t SET d = ? WHERE id = 1',
      expected: "UPDATE t SET d = '2026-11-29 10:20:30.004' WHERE id = 1",
    },
    {
      name: 'in VALUES',
      sql: 'INSERT INTO t (id, d) VALUES (1, ?)',
      expected: "INSERT INTO t (id, d) VALUES (1, '2026-11-29 10:20:30.004')",
    },
    {
      name: 'in VALUES before ON DUPLICATE KEY UPDATE',
      sql: 'INSERT INTO t (id, d) VALUES (1, ?) ON DUPLICATE KEY UPDATE d = VALUES(d)',
      expected:
        "INSERT INTO t (id, d) VALUES (1, '2026-11-29 10:20:30.004') ON DUPLICATE KEY UPDATE d = VALUES(d)",
    },
    {
      name: 'in IN',
      sql: 'SELECT * FROM t WHERE d IN (1, ?)',
      expected: "SELECT * FROM t WHERE d IN (1, '2026-11-29 10:20:30.004')",
    },
    {
      name: 'in a WHERE clause after SET',
      sql: 'UPDATE t SET a = 1 WHERE d IN (1, ?)',
      expected: "UPDATE t SET a = 1 WHERE d IN (1, '2026-11-29 10:20:30.004')",
    },
    {
      name: 'in a statement after a SET statement',
      sql: 'SET @a = 1; SELECT 1, ?',
      expected: "SET @a = 1; SELECT 1, '2026-11-29 10:20:30.004'",
    },
    {
      name: 'after a SET written in a string',
      sql: "SELECT 'SET a = 1', ?",
      expected: "SELECT 'SET a = 1', '2026-11-29 10:20:30.004'",
    },
    {
      name: 'after a SET written in a comment',
      sql: 'SELECT 1 /* SET a = 1 */, ?',
      expected: "SELECT 1 /* SET a = 1 */, '2026-11-29 10:20:30.004'",
    },
  ];

  for (const { name, sql, expected } of valuePositions)
    it(`should write a Date ${name}`, () => {
      const unset = format(sql, [makeDate()], {
        stringifyObjects: false,
        timezone: 'Z',
      });
      const stringified = format(sql, [makeDate()], {
        stringifyObjects: true,
        timezone: 'Z',
      });

      assert.strictEqual(unset, expected);
      assert.strictEqual(stringified, expected);
    });

  it('should write Dates held in an array or a Set', () => {
    const list = format(
      'SELECT * FROM t WHERE d IN (?)',
      [[makeDate(), makeDate()]],
      { stringifyObjects: false, timezone: 'Z' }
    );
    const rows = format('INSERT INTO t (id, d) VALUES ?', [[[1, makeDate()]]], {
      stringifyObjects: false,
      timezone: 'Z',
    });
    const set = format(
      'SELECT * FROM t WHERE d IN (?)',
      [new Set([makeDate()])],
      { stringifyObjects: false, timezone: 'Z' }
    );

    assert.strictEqual(
      list,
      "SELECT * FROM t WHERE d IN ('2026-11-29 10:20:30.004', '2026-11-29 10:20:30.004')"
    );
    assert.strictEqual(
      rows,
      "INSERT INTO t (id, d) VALUES (1, '2026-11-29 10:20:30.004')"
    );
    assert.strictEqual(
      set,
      "SELECT * FROM t WHERE d IN ('2026-11-29 10:20:30.004')"
    );
  });

  it('should write a Date held in a field of an object expanded in SET', () => {
    const object = format('UPDATE t SET ?', [{ d: makeDate() }], {
      stringifyObjects: false,
      timezone: 'Z',
    });
    const map = format('UPDATE t SET ?', [new Map([['d', makeDate()]])], {
      stringifyObjects: false,
      timezone: 'Z',
    });
    const mark = format(
      'SELECT * FROM t WHERE ?',
      [expand({ d: makeDate() })],
      { stringifyObjects: false, timezone: 'Z' }
    );

    assert.strictEqual(object, "UPDATE t SET `d` = '2026-11-29 10:20:30.004'");
    assert.strictEqual(map, "UPDATE t SET `d` = '2026-11-29 10:20:30.004'");
    assert.strictEqual(
      mark,
      "SELECT * FROM t WHERE `d` = '2026-11-29 10:20:30.004'"
    );
  });

  it('should write a Date given to escape, which has no position', () => {
    const nullish = escape(makeDate(), {
      stringifyObjects: undefined,
      timezone: 'Z',
    });
    const unset = escape(makeDate(), {
      stringifyObjects: false,
      timezone: 'Z',
    });

    assert.strictEqual(nullish, "'2026-11-29 10:20:30.004'");
    assert.strictEqual(unset, "'2026-11-29 10:20:30.004'");
  });
});

describe('Dates: written as a datetime whether objects are stringified or not', () => {
  const queries = [
    {
      name: 'a SELECT',
      sql: 'SELECT * FROM events WHERE created_at = ?',
      values: [new Date(2026, 0, 1, 7, 30)],
      expected:
        "SELECT * FROM events WHERE created_at = '2026-01-01 07:30:00.000'",
    },
    {
      name: 'an INSERT',
      sql: 'INSERT INTO logs (message, created_at) VALUES (?, ?)',
      values: ['test', new Date(2025, 11, 31, 21, 0)],
      expected:
        "INSERT INTO logs (message, created_at) VALUES ('test', '2025-12-31 21:00:00.000')",
    },
  ];

  for (const { name, sql, values, expected } of queries) {
    it(`should format a Date in ${name} as a datetime string, not as [object Object], when stringifyObjects is false`, () => {
      const actual = format(sql, values, { stringifyObjects: false });

      assert.strictEqual(actual, expected);
    });

    it(`should format a Date in ${name} as a datetime string, not as [object Object], when stringifyObjects is true`, () => {
      const actual = format(sql, values, { stringifyObjects: true });

      assert.strictEqual(actual, expected);
    });
  }
});

describe('Dates: a query with a quote that NO_BACKSLASH_ESCAPES rejects', () => {
  const sqlMode = { noBackslashEscapes: true };

  it('should keep the error of a later placeholder for a Date outside an assignment list', () => {
    assert.throws(
      () =>
        format(
          "UPDATE t SET a = 1 WHERE b IN (1, ?) AND c = a/?*2 AND d = 'x\\' '",
          [makeDate(), raw('')],
          { stringifyObjects: false, timezone: 'Z', sqlMode }
        ),
      joinedCommentAt(47)
    );
  });

  it('should reject the quote first for a Date in an assignment list, as for an object there', () => {
    const sql = "UPDATE t SET a = 1, ? , a/?*2 WHERE d = 'x\\' '";

    assert.throws(
      () =>
        format(sql, [makeDate(), raw('')], {
          stringifyObjects: false,
          timezone: 'Z',
          sqlMode,
        }),
      ambiguousQuoteAt(43)
    );
    assert.throws(
      () =>
        format(sql, [{}, raw('')], {
          stringifyObjects: false,
          timezone: 'Z',
          sqlMode,
        }),
      ambiguousQuoteAt(43)
    );
  });
});
