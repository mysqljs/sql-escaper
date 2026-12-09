import type { EscapeOptions, SqlValue } from '../src/index.ts';
import { assert, describe, it, test } from 'poku';
import {
  compile,
  escape,
  EXPAND_SYMBOL,
  format as formatOnce,
  isExpand,
  raw,
} from '../src/index.ts';
import { format } from './__utils__/format.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };

const temporals = [
  {
    name: 'Temporal.PlainDate',
    make: () => Temporal.PlainDate.from('2026-11-29'),
    written: "'2026-11-29'",
  },
  {
    name: 'Temporal.PlainDateTime',
    make: () => Temporal.PlainDateTime.from('2026-11-29T10:20:30.004'),
    written: "'2026-11-29 10:20:30.004'",
  },
  {
    name: 'Temporal.PlainTime',
    make: () => Temporal.PlainTime.from('10:20:30'),
    written: "'10:20:30'",
  },
  {
    name: 'Temporal.Instant',
    make: () => Temporal.Instant.from('2026-11-29T10:20:30.004Z'),
    written: "'2026-11-29 10:20:30.004'",
  },
  {
    name: 'Temporal.ZonedDateTime',
    make: () =>
      Temporal.Instant.from('2026-11-29T10:20:30.004Z').toZonedDateTimeISO(
        '+02:00'
      ),
    written: "'2026-11-29 10:20:30.004'",
  },
];

const withMark = <Value extends object>(
  value: Value,
  content: unknown = { id: 1 }
) => Object.assign(value, { [EXPAND_SYMBOL]: true, value: content });

test('Temporal.Instant is escaped like a Date', () => {
  const instant = Temporal.Instant.from('2012-05-07T11:42:03.002Z');
  const actual = escape(instant, { timezone: 'Z' });

  assert.strictEqual(actual, "'2012-05-07 11:42:03.002'");
});

test('Temporal.Instant honors the timezone option', () => {
  const instant = Temporal.Instant.from('2012-05-07T11:42:03.002Z');
  const actual = escape(instant, { timezone: '+0200' });

  assert.strictEqual(actual, "'2012-05-07 13:42:03.002'");
});

test('Temporal.ZonedDateTime is escaped as an absolute time', () => {
  const zoned = Temporal.Instant.from(
    '2012-05-07T11:42:03.002Z'
  ).toZonedDateTimeISO('+02:00');
  const actual = escape(zoned, { timezone: 'Z' });

  assert.strictEqual(actual, "'2012-05-07 11:42:03.002'");
});

test('Temporal.PlainDateTime is escaped ignoring the time zone', () => {
  const plain = Temporal.PlainDateTime.from('2012-05-07T11:42:03.002');
  const actual = escape(plain, { timezone: '+0200' });

  assert.strictEqual(actual, "'2012-05-07 11:42:03.002'");
});

test('Temporal.PlainDate is escaped as a DATE literal', () => {
  assert.strictEqual(
    escape(Temporal.PlainDate.from('2012-05-07')),
    "'2012-05-07'"
  );
});

test('Temporal.PlainTime is escaped as a TIME literal', () => {
  assert.strictEqual(escape(Temporal.PlainTime.from('11:42:03')), "'11:42:03'");
});

test('Temporal.PlainTime keeps every digit of its fraction, past microseconds too', () => {
  assert.strictEqual(
    escape(Temporal.PlainTime.from('11:42:03.123456789')),
    "'11:42:03.123456789'"
  );
});

test('Temporal types without a MySQL equivalent fall back to their ISO string', () => {
  assert.strictEqual(
    escape(Temporal.Duration.from({ hours: 2, minutes: 30 })),
    "'PT2H30M'"
  );
  assert.strictEqual(
    escape(Temporal.PlainYearMonth.from('2012-05')),
    "'2012-05'"
  );
  assert.strictEqual(escape(Temporal.PlainMonthDay.from('05-07')), "'05-07'");
});

describe('Temporal: a Temporal that carries the properties of a mark is written as the Temporal itself', () => {
  for (const { name, make, written } of temporals) {
    it(`should write a marked ${name} outside SET as the ${name} itself`, () => {
      const inWhere = format('SELECT * FROM t WHERE ?', [withMark(make())], {
        unsafe: { expandObjects: true },
        timezone: 'Z',
      });
      const inComparison = format(
        'SELECT * FROM t WHERE x = ?',
        [withMark(make())],
        { unsafe: { expandObjects: true }, timezone: 'Z' }
      );

      assert.strictEqual(inWhere, `SELECT * FROM t WHERE ${written}`);
      assert.strictEqual(inComparison, `SELECT * FROM t WHERE x = ${written}`);
    });

    it(`should refuse a marked ${name} in SET and ON DUPLICATE KEY UPDATE, as it refuses the ${name} itself`, () => {
      assert.throws(
        () => format('UPDATE t SET ?', [withMark(make())]),
        listBufferOrDateToSet
      );
      assert.throws(
        () =>
          format('INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?', [
            withMark(make()),
          ]),
        listBufferOrDateToSet
      );
    });

    it(`should refuse a marked ${name} in SET and ON DUPLICATE KEY UPDATE even with expandObjects`, () => {
      assert.throws(
        () => format('UPDATE t SET ?', [withMark(make())], expandObjects),
        listBufferOrDateToSet
      );
      assert.throws(
        () =>
          format(
            'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
            [withMark(make())],
            expandObjects
          ),
        listBufferOrDateToSet
      );
    });

    it(`should tell that a marked ${name} is not a mark`, () => {
      assert.strictEqual(isExpand(withMark(make())), false);
    });

    it(`should escape a marked ${name} as the ${name} itself`, () => {
      const escaped = escape(withMark(make()), { timezone: 'Z' });
      const withExpandObjects = escape(withMark(make()), {
        unsafe: { expandObjects: true },
        timezone: 'Z',
      });

      assert.strictEqual(escaped, written);
      assert.strictEqual(withExpandObjects, written);
    });
  }

  it('should write a marked Temporal nested in a list or an object as the Temporal itself', () => {
    const inList = format('SELECT * FROM t WHERE x IN (?)', [
      [withMark(Temporal.PlainDate.from('2026-11-29'))],
    ]);
    const inField = format(
      'UPDATE t SET ?',
      [{ at: withMark(Temporal.PlainDate.from('2026-11-29')) }],
      expandObjects
    );

    assert.strictEqual(inList, "SELECT * FROM t WHERE x IN ('2026-11-29')");
    assert.strictEqual(inField, "UPDATE t SET `at` = '2026-11-29'");
  });
});

describe('Temporal: a marked Temporal is written as the Temporal itself even when the content of its mark cannot be written', () => {
  const contents = [
    {
      name: 'an empty object',
      content: {},
      sql: 'SELECT * FROM t WHERE x = ?',
      expected: "SELECT * FROM t WHERE x = '2026-11-29'",
    },
    {
      name: 'an empty Map',
      content: new Map(),
      sql: 'SELECT * FROM t WHERE x = ?',
      expected: "SELECT * FROM t WHERE x = '2026-11-29'",
    },
    {
      name: 'only functions',
      content: { run: () => {} },
      sql: 'SELECT * FROM t WHERE x = ?',
      expected: "SELECT * FROM t WHERE x = '2026-11-29'",
    },
    {
      name: 'a field that cannot become text',
      content: { a: Object.create(null) },
      sql: 'SELECT * FROM t WHERE x = ?',
      expected: "SELECT * FROM t WHERE x = '2026-11-29'",
    },
    {
      name: 'a raw value that closes the executable comment around it',
      content: { a: raw('1 */') },
      sql: '/*!50000 SELECT * FROM t WHERE x = ? */',
      expected: "/*!50000 SELECT * FROM t WHERE x = '2026-11-29' */",
    },
    {
      name: 'a raw value that forms a comment with the characters after it',
      content: { a: raw('1 -') },
      sql: 'SELECT * FROM t WHERE x = ?- 2',
      expected: "SELECT * FROM t WHERE x = '2026-11-29'- 2",
    },
    {
      name: 'a Temporal',
      content: Temporal.PlainDate.from('2020-01-02'),
      sql: 'SELECT * FROM t WHERE x = ?',
      expected: "SELECT * FROM t WHERE x = '2026-11-29'",
    },
  ];

  for (const { name, content, sql, expected } of contents)
    it(`should write a marked Temporal whose mark holds ${name} as the Temporal itself`, () => {
      assert.strictEqual(
        format(sql, [withMark(Temporal.PlainDate.from('2026-11-29'), content)]),
        expected
      );
    });

  it('should write a marked Temporal whose mark holds a value with a toSqlString that throws as the Temporal itself, with the unsafe use toSqlString', () => {
    const content = {
      a: {
        toSqlString: (): string => {
          throw new RangeError(
            'the content of a mark on a Temporal is never written'
          );
        },
      },
    };
    const actual = format(
      'SELECT * FROM t WHERE x = ?',
      [withMark(Temporal.PlainDate.from('2026-11-29'), content)],
      { unsafe: { toSqlString: true } }
    );

    assert.strictEqual(actual, "SELECT * FROM t WHERE x = '2026-11-29'");
  });
});

describe('Temporal: a marked Temporal sets the columns it owns, never the content of its mark', () => {
  const columnLoggedTo = (
    steps: string[],
    column: string
  ): PropertyDescriptor => ({
    enumerable: true,
    get: () => {
      steps.push(`read ${column}`);

      return {
        toSqlString: () => {
          steps.push(`write ${column}`);

          return '1';
        },
      };
    },
  });
  const settings: EscapeOptions = {
    unsafe: { expandObjects: true, toSqlString: true },
  };
  const writers: { name: string; write: (value: SqlValue) => string }[] = [
    {
      name: 'format',
      write: (value) => formatOnce('UPDATE t SET ?', [value], settings),
    },
    {
      name: 'a plan',
      write: (value) => compile('UPDATE t SET ?', settings).format([value]),
    },
  ];
  const stepsOfSetting = (
    marked: boolean,
    write: (value: SqlValue) => string
  ): string[] => {
    const steps: string[] = [];
    const date = Object.defineProperties(
      Temporal.PlainDate.from('2026-11-29'),
      {
        first: columnLoggedTo(steps, 'first'),
        second: columnLoggedTo(steps, 'second'),
      }
    );

    write(marked ? withMark(date) : date);

    return steps;
  };

  it('should set the columns a marked Temporal owns besides its mark, as the same Temporal without the mark sets them', () => {
    const unmarked = format(
      'UPDATE t SET ?',
      [
        Object.assign(Temporal.PlainDate.from('2026-11-29'), {
          status: 'done',
        }),
      ],
      expandObjects
    );
    const marked = format(
      'UPDATE t SET ?',
      [
        withMark(
          Object.assign(Temporal.PlainDate.from('2026-11-29'), {
            status: 'done',
          })
        ),
      ],
      expandObjects
    );

    assert.strictEqual(unmarked, "UPDATE t SET `status` = 'done'");
    assert.strictEqual(marked, "UPDATE t SET `status` = 'done'");
  });

  it('should set the columns a marked Temporal owns even when the content of its mark has none', () => {
    const marked = format(
      'UPDATE t SET ?',
      [
        withMark(
          Object.assign(Temporal.PlainDate.from('2026-11-29'), {
            status: 'done',
          }),
          {}
        ),
      ],
      expandObjects
    );

    assert.strictEqual(marked, "UPDATE t SET `status` = 'done'");
  });

  for (const { name, write } of writers)
    it(`should read each column a marked Temporal owns right before writing it, in the order the same Temporal without the mark does, through ${name}`, () => {
      const unmarked = stepsOfSetting(false, write);
      const marked = stepsOfSetting(true, write);

      assert.deepStrictEqual(unmarked, [
        'read first',
        'write first',
        'read second',
        'write second',
      ]);
      assert.deepStrictEqual(marked, [
        'read first',
        'write first',
        'read second',
        'write second',
      ]);
    });

  it('should set the entries of a Map tagged as a Temporal that carries a mark, as the same Map without the mark sets them', () => {
    const tagged = () =>
      Object.defineProperty(new Map([['status', 'done']]), Symbol.toStringTag, {
        value: 'Temporal.PlainDate',
      });
    const unmarked = format('UPDATE t SET ?', [tagged()], expandObjects);
    const marked = format(
      'UPDATE t SET ?',
      [withMark(tagged())],
      expandObjects
    );

    assert.strictEqual(unmarked, "UPDATE t SET `status` = 'done'");
    assert.strictEqual(marked, "UPDATE t SET `status` = 'done'");
  });
});

describe('Temporal: a Temporal and the marks around it keep their behavior', () => {
  for (const { name, make, written } of temporals) {
    it(`should refuse the ${name} itself in SET and ON DUPLICATE KEY UPDATE, where it has no column to set, whatever expandObjects is`, () => {
      for (const unsafe of [
        undefined,
        { expandObjects: true },
        { expandObjects: false },
      ]) {
        assert.throws(
          () => format('UPDATE t SET ?', [make()], { unsafe }),
          listBufferOrDateToSet
        );
        assert.throws(
          () =>
            format(
              'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
              [make()],
              { unsafe }
            ),
          listBufferOrDateToSet
        );
      }
    });

    it(`should write the ${name} itself outside SET`, () => {
      const withExpandObjects = format(
        'SELECT * FROM t WHERE x = ?',
        [make()],
        { unsafe: { expandObjects: true }, timezone: 'Z' }
      );
      const byDefault = format('SELECT * FROM t WHERE x = ?', [make()], {
        timezone: 'Z',
      });

      assert.strictEqual(
        withExpandObjects,
        `SELECT * FROM t WHERE x = ${written}`
      );
      assert.strictEqual(byDefault, `SELECT * FROM t WHERE x = ${written}`);
    });
  }

  it('should still read a mark whose content is a Temporal as a mark, which has no column to set', () => {
    const mark = {
      [EXPAND_SYMBOL]: true,
      value: Temporal.PlainDate.from('2026-11-29'),
    };
    const counted = isExpand(mark);

    assert.strictEqual(counted, true);
    assert.throws(() => format('UPDATE t SET ?', [mark]), noColumnToSet);
    assert.throws(
      () => format('SELECT * FROM t WHERE ?', [mark]),
      noColumnToSet
    );
  });
});
