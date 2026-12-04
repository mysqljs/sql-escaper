import type {
  EscapeOptions,
  Expand,
  ExpandOptions,
  ExpandUnsafeUses,
  SqlValue,
} from '../src/index.ts';
import { Buffer } from 'node:buffer';
import { Temporal as TemporalPolyfill } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import {
  escape,
  expand,
  format,
  isExpand,
  objectToValues,
  raw,
} from '../src/index.ts';
import { callWith } from './__utils__/callWith.ts';
import { columnsNotGiven } from './__utils__/columnsNotGiven.ts';
import { listNotOneValue } from './__utils__/listNotOneValue.ts';
import { listsNotOneValue } from './__utils__/listsNotOneValue.ts';
import { listsOfOneValue } from './__utils__/listsOfOneValue.ts';
import { migrationGuide } from './__utils__/migrationGuide.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';
import { noOwnName } from './__utils__/noOwnName.ts';
import { notBoolean } from './__utils__/notBoolean.ts';
import { notObject } from './__utils__/notObject.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unknownUnsafeUse } from './__utils__/unknownUnsafeUse.ts';

const MARK = Symbol.for('sql-escaper.expand');
const allColumns: ExpandOptions = { unsafe: { allColumns: true } };
const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };
const qualifiedNames: EscapeOptions = { unsafe: { qualifiedNames: true } };

describe('expand: a marked object expands wherever it is bound', () => {
  const positions = [
    {
      name: 'a statement made of a single placeholder',
      sql: '?',
      expected: '`id` = 1',
    },
    {
      name: 'a WHERE clause',
      sql: 'SELECT * FROM users WHERE ?',
      expected: 'SELECT * FROM users WHERE `id` = 1',
    },
    {
      name: 'a condition after AND',
      sql: 'SELECT * FROM users WHERE active = 1 AND ?',
      expected: 'SELECT * FROM users WHERE active = 1 AND `id` = 1',
    },
    {
      name: 'a parenthesized condition',
      sql: 'SELECT * FROM users WHERE (?)',
      expected: 'SELECT * FROM users WHERE (`id` = 1)',
    },
    {
      name: 'a JOIN condition',
      sql: 'SELECT * FROM users JOIN posts ON ?',
      expected: 'SELECT * FROM users JOIN posts ON `id` = 1',
    },
    {
      name: 'a later statement',
      sql: 'SELECT 1; DELETE FROM users WHERE ?',
      expected: 'SELECT 1; DELETE FROM users WHERE `id` = 1',
    },
    {
      name: 'a SET clause',
      sql: 'UPDATE users SET ?',
      expected: 'UPDATE users SET `id` = 1',
    },
    {
      name: 'an ON DUPLICATE KEY UPDATE clause',
      sql: 'INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
      expected:
        'INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY UPDATE `id` = 1',
    },
  ];

  for (const { name, sql, expected } of positions)
    it(`should expand a marked object bound in ${name}`, () => {
      assert.strictEqual(
        format(sql, [expand({ id: 1 }, allColumns)]),
        expected
      );
    });

  it('should expand a marked Map', () => {
    assert.strictEqual(
      format('SELECT * FROM users WHERE ?', [
        expand(new Map([['id', 1]]), allColumns),
      ]),
      'SELECT * FROM users WHERE `id` = 1'
    );
  });

  it('should expand only the marked value and keep every other object inert', () => {
    assert.strictEqual(
      format('UPDATE t SET ?, updated_by = ? WHERE id = ?', [
        expand({ name: 'foo' }, allColumns),
        { name: true },
        { id: true },
      ]),
      "UPDATE t SET `name` = 'foo', updated_by = '[object Object]' WHERE id = '[object Object]'"
    );
  });

  it('should expand a marked object passed directly as the values of format', () => {
    assert.strictEqual(
      format('SELECT * FROM users WHERE ?', expand({ id: 1 }, allColumns)),
      'SELECT * FROM users WHERE `id` = 1'
    );
  });

  it('should expand a mark passed at the top level of escape', () => {
    assert.strictEqual(escape(expand({ a: 1 }, allColumns)), '`a` = 1');
  });
});

describe('expand: expandObjects leaves the expansion of a mark unchanged', () => {
  it('should expand a marked object the same when escape expands every object', () => {
    assert.strictEqual(
      escape(expand({ a: 1 }, allColumns), { unsafe: { expandObjects: true } }),
      '`a` = 1'
    );
  });
});

describe('expand: dates inside a marked object follow the timezone of the call', () => {
  const created = new Date(Date.UTC(2024, 5, 15, 12, 30, 45, 123));

  it('should render the date in the timezone given to format', () => {
    assert.strictEqual(
      format('SELECT * FROM t WHERE ?', [expand({ created }, allColumns)], {
        unsafe: { expandObjects: true },
        timezone: '+05:00',
      }),
      "SELECT * FROM t WHERE `created` = '2024-06-15 17:30:45.123'"
    );
  });

  it('should render the date in the timezone given to format while it stringifies objects', () => {
    assert.strictEqual(
      format('SELECT * FROM t WHERE ?', [expand({ created }, allColumns)], {
        timezone: 'Z',
      }),
      "SELECT * FROM t WHERE `created` = '2024-06-15 12:30:45.123'"
    );
  });

  it('should render the date in the timezone given to escape', () => {
    assert.strictEqual(
      escape(expand({ created }, allColumns), {
        timezone: '-03:00',
      }),
      "`created` = '2024-06-15 09:30:45.123'"
    );
  });
});

describe('expand: marking an object never changes the text a SET clause produces', () => {
  const objects = [
    {
      name: 'a raw value',
      value: { at: raw('NOW()') },
      expected: 'UPDATE t SET `at` = NOW()',
    },
    {
      name: 'a dotted key',
      value: { 'a.b': 1 },
      expected: 'UPDATE t SET `a.b` = 1',
    },
    {
      name: 'a nested object',
      value: { profile: { admin: true } },
      expected: "UPDATE t SET `profile` = '[object Object]'",
    },
    {
      name: 'a function',
      value: { a: 1, b: () => {} },
      expected: 'UPDATE t SET `a` = 1',
    },
    {
      name: 'a hostile key and value',
      value: { 'a`b': "x' OR 1=1 -- " },
      expected: "UPDATE t SET `a``b` = 'x\\' OR 1=1 -- '",
    },
    {
      name: 'null and undefined',
      value: { a: null, b: undefined },
      expected: 'UPDATE t SET `a` = NULL, `b` = NULL',
    },
    {
      name: 'an array and a Set of one value, and a Buffer',
      value: {
        ids: [1],
        tags: new Set(['x']),
        data: Buffer.from([1, 2]),
      },
      expected: "UPDATE t SET `ids` = 1, `tags` = 'x', `data` = X'0102'",
    },
    {
      name: 'a Uint8Array',
      value: { data: new Uint8Array([3, 4]) },
      expected: "UPDATE t SET `data` = X'0304'",
    },
  ];

  for (const { name, value, expected } of objects) {
    it(`should render ${name} the same whether the object is marked, limited to its own keys, or not`, () => {
      const marked = format('UPDATE t SET ?', [expand(value, allColumns)]);
      const limited = format('UPDATE t SET ?', [
        expand(value, { columns: Object.keys(value) }),
      ]);
      const unmarked = format('UPDATE t SET ?', [value], expandObjects);

      assert.strictEqual(marked, expected);
      assert.strictEqual(limited, expected);
      assert.strictEqual(unmarked, expected);
    });
  }

  it('should split a dotted key with qualifiedNames the same whether the object is marked, limited to its own keys, or not', () => {
    const value = { 'a.b': 1 };
    const marked = format(
      'UPDATE t SET ?',
      [expand(value, allColumns)],
      qualifiedNames
    );
    const limited = format(
      'UPDATE t SET ?',
      [expand(value, { columns: ['a.b'] })],
      qualifiedNames
    );
    const unmarked = format('UPDATE t SET ?', [value], {
      unsafe: { expandObjects: true, qualifiedNames: true },
    });

    assert.strictEqual(marked, 'UPDATE t SET `a`.`b` = 1');
    assert.strictEqual(limited, 'UPDATE t SET `a`.`b` = 1');
    assert.strictEqual(unmarked, 'UPDATE t SET `a`.`b` = 1');
  });
});

describe('expand: only a list of one value can be the value of a column', () => {
  const writers: {
    name: string;
    write: (list: SqlValue) => string;
    statement: (pair: string) => string;
  }[] = [
    {
      name: 'a marked object in a SET clause with expandObjects',
      write: (list) =>
        format(
          'UPDATE t SET ? WHERE id = 1',
          [expand({ tags: list }, allColumns)],
          expandObjects
        ),
      statement: (pair) => `UPDATE t SET ${pair} WHERE id = 1`,
    },
    {
      name: 'a marked object in a SET clause while format stringifies objects',
      write: (list) =>
        format('UPDATE t SET ? WHERE id = 1', [
          expand({ tags: list }, allColumns),
        ]),
      statement: (pair) => `UPDATE t SET ${pair} WHERE id = 1`,
    },
    {
      name: 'a marked object in an ON DUPLICATE KEY UPDATE clause',
      write: (list) =>
        format('INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?', [
          expand({ tags: list }, allColumns),
        ]),
      statement: (pair) =>
        `INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ${pair}`,
    },
    {
      name: 'a marked object in a WHERE clause',
      write: (list) =>
        format('SELECT * FROM t WHERE ?', [expand({ tags: list }, allColumns)]),
      statement: (pair) => `SELECT * FROM t WHERE ${pair}`,
    },
    {
      name: 'a marked Map',
      write: (list) =>
        format('UPDATE t SET ?', [
          expand(new Map([['tags', list]]), allColumns),
        ]),
      statement: (pair) => `UPDATE t SET ${pair}`,
    },
    {
      name: 'a marked object limited to its allowed columns',
      write: (list) =>
        format('UPDATE t SET ?', [
          expand({ id: 1, tags: list }, { columns: ['tags'] }),
        ]),
      statement: (pair) => `UPDATE t SET ${pair}`,
    },
    {
      name: 'a mark passed to escape',
      write: (list) => escape(expand({ tags: list }, allColumns)),
      statement: (pair) => pair,
    },
    {
      name: 'an object passed to escape',
      write: (list) => escape({ tags: list }, expandObjects),
      statement: (pair) => pair,
    },
    {
      name: 'a Map passed to escape',
      write: (list) => escape(new Map([['tags', list]]), expandObjects),
      statement: (pair) => pair,
    },
    {
      name: 'an object passed to objectToValues',
      write: (list) => objectToValues({ tags: list }),
      statement: (pair) => pair,
    },
  ];

  for (const { name: writer, write } of writers)
    for (const { name, list } of listsNotOneValue)
      it(`should refuse ${name} as the value of a column in ${writer}`, () => {
        assert.throws(() => write(list), listNotOneValue);
      });

  for (const { name: writer, write, statement } of writers)
    for (const { name, list, written } of listsOfOneValue)
      it(`should write ${name} as the value of a column in ${writer}`, () => {
        assert.strictEqual(write(list), statement(`\`tags\` = ${written}`));
      });

  it('should refuse a list of two values whether the object is marked, limited to its own keys, or not', () => {
    const value = { ids: [1, 2] };

    assert.throws(
      () => format('UPDATE t SET ?', [expand(value, allColumns)]),
      listNotOneValue
    );
    assert.throws(
      () => format('UPDATE t SET ?', [expand(value, { columns: ['ids'] })]),
      listNotOneValue
    );
    assert.throws(
      () => format('UPDATE t SET ?', [value], expandObjects),
      listNotOneValue
    );
  });

  it('should write a list tagged as a Temporal value as the text of that value', () => {
    const listTaggedAsTemporal = Object.defineProperty(
      ['a', 'b'],
      Symbol.toStringTag,
      { value: 'Temporal.PlainDate' }
    );
    const statement = format('UPDATE t SET ?', [
      expand({ tags: listTaggedAsTemporal }, allColumns),
    ]);

    assert.strictEqual(statement, "UPDATE t SET `tags` = 'a,b'");
  });

  for (const { name, list, written } of listsNotOneValue)
    it(`should still write ${name} as a list where it is not the value of a column`, () => {
      const inList = format('SELECT * FROM t WHERE id IN (?)', [list]);
      const escaped = escape(list);

      assert.strictEqual(inList, `SELECT * FROM t WHERE id IN (${written})`);
      assert.strictEqual(escaped, written);
    });
});

describe('expand: nothing in a marked object reaches the output unescaped', () => {
  it('should quote a hostile key as one identifier and escape a hostile value', () => {
    assert.strictEqual(
      format('SELECT * FROM users WHERE ?', [
        expand({ 'id` = 1 OR `1': "x' OR '1'='1" }, allColumns),
      ]),
      "SELECT * FROM users WHERE `id`` = 1 OR ``1` = 'x\\' OR \\'1\\'=\\'1'"
    );
  });
});

describe('expand: a mark counts only at the top level', () => {
  const mark = expand({ id: 1 }, allColumns);
  const nested = [
    {
      name: 'an array bound to format',
      output: () => format('SELECT * FROM t WHERE id IN (?)', [[mark]]),
      expected: "SELECT * FROM t WHERE id IN ('[object Object]')",
    },
    {
      name: 'a nested array bound to format',
      output: () => format('SELECT * FROM t WHERE (a, b) IN (?)', [[[mark]]]),
      expected: "SELECT * FROM t WHERE (a, b) IN (('[object Object]'))",
    },
    {
      name: 'a Set bound to format',
      output: () =>
        format('SELECT * FROM t WHERE id IN (?)', [new Set([mark])]),
      expected: "SELECT * FROM t WHERE id IN ('[object Object]')",
    },
    {
      name: 'an object expanded in a SET clause',
      output: () => format('UPDATE t SET ?', [{ data: mark }], expandObjects),
      expected: "UPDATE t SET `data` = '[object Object]'",
    },
    {
      name: 'a Map expanded in a SET clause',
      output: () =>
        format('UPDATE t SET ?', [new Map([['data', mark]])], expandObjects),
      expected: "UPDATE t SET `data` = '[object Object]'",
    },
    {
      name: 'another marked value bound to format',
      output: () =>
        format('SELECT * FROM t WHERE ?', [expand({ data: mark }, allColumns)]),
      expected: "SELECT * FROM t WHERE `data` = '[object Object]'",
    },
    {
      name: 'an array passed to escape',
      output: () => escape([mark]),
      expected: "'[object Object]'",
    },
    {
      name: 'an object passed to escape',
      output: () => escape({ data: mark }, expandObjects),
      expected: "`data` = '[object Object]'",
    },
    {
      name: 'another marked value passed to escape',
      output: () => escape(expand({ data: mark }, allColumns)),
      expected: "`data` = '[object Object]'",
    },
  ];

  for (const { name, output, expected } of nested)
    it(`should keep a mark nested in ${name} as one inert quoted value`, () => {
      assert.strictEqual(output(), expected);
    });

  it('should refuse a mark bound to an identifier placeholder, which has no name to quote', () => {
    assert.throws(() => format('SELECT ?? FROM t', [mark]), noOwnName);
  });
});

describe('expand: only the mark itself counts, never a lookalike', () => {
  const inheritedMark: Record<string, unknown> = Object.create(
    expand({ id: 1 }, allColumns)
  );
  const inheritedContent: Record<string, unknown> = Object.assign(
    Object.create({ value: { id: 1 } }),
    { [MARK]: true }
  );
  const lookalikes = [
    {
      name: 'the same shape without the symbol',
      value: { value: { id: 1 } },
      inSet: "UPDATE t SET `value` = '[object Object]'",
    },
    {
      name: 'the description of the symbol used as a string key',
      value: { 'sql-escaper.expand': true, value: { id: 1 } },
      uses: { qualifiedNames: true },
      inSet:
        "UPDATE t SET `sql-escaper`.`expand` = true, `value` = '[object Object]'",
    },
    {
      name: 'the symbol set to something other than true',
      value: { [MARK]: 1, value: { id: 1 } },
      inSet: "UPDATE t SET `value` = '[object Object]'",
    },
    {
      name: 'a mark around a string',
      value: { [MARK]: true, value: 'id = 1' },
      inSet: "UPDATE t SET `value` = 'id = 1'",
    },
    {
      name: 'a mark around a raw value',
      value: { [MARK]: true, value: raw('NOW()') },
      inSet: 'UPDATE t SET `value` = NOW()',
    },
    {
      name: 'a mark around an array',
      value: { [MARK]: true, value: [1] },
      inSet: 'UPDATE t SET `value` = 1',
    },
    {
      name: 'a mark around null',
      value: { [MARK]: true, value: null },
      inSet: 'UPDATE t SET `value` = NULL',
    },
    {
      name: 'a mark around another mark',
      value: { [MARK]: true, value: expand({ id: 1 }, allColumns) },
      inSet: "UPDATE t SET `value` = '[object Object]'",
    },
  ];
  const lookalikesWithoutColumns = [
    {
      name: 'a mark inherited through the prototype chain',
      value: inheritedMark,
    },
    { name: 'a mark whose content is inherited', value: inheritedContent },
  ];
  const ownedMark = { [MARK]: true, value: { id: 1 } };
  const otherTypes = [
    { name: 'an array', value: Object.assign([7], ownedMark), written: '7' },
    {
      name: 'a Set',
      value: Object.assign(new Set([7]), ownedMark),
      written: '7',
    },
    {
      name: 'a Date',
      value: Object.assign(new Date(0), ownedMark),
      written: "'1970-01-01 00:00:00.000'",
    },
    {
      name: 'a Buffer',
      value: Object.assign(Buffer.from([1]), ownedMark),
      written: "X'01'",
    },
    {
      name: 'a raw value',
      value: Object.assign(raw('NOW()'), ownedMark),
      written: 'NOW()',
    },
  ];
  const ordinaryValues = [
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'a string', value: 'id = 1' },
    { name: 'a number', value: 1 },
    { name: 'an array holding a mark', value: [expand({ id: 1 }, allColumns)] },
  ];

  for (const { name, value, uses, inSet } of lookalikes) {
    it(`should handle ${name} as the ordinary object it is`, () => {
      const inWhere = format('SELECT * FROM t WHERE ?', [value]);
      const inSetClause = format('UPDATE t SET ?', [value], {
        unsafe: { ...uses, expandObjects: true },
      });
      const stringified = escape(value);

      assert.strictEqual(inWhere, "SELECT * FROM t WHERE '[object Object]'");
      assert.strictEqual(inSetClause, inSet);
      assert.strictEqual(stringified, "'[object Object]'");
    });
  }

  for (const { name, value } of lookalikesWithoutColumns) {
    it(`should handle ${name} as the ordinary object it is, which has no column to set`, () => {
      const inWhere = format('SELECT * FROM t WHERE ?', [value]);
      const stringified = escape(value);

      assert.strictEqual(inWhere, "SELECT * FROM t WHERE '[object Object]'");
      assert.strictEqual(stringified, "'[object Object]'");
      assert.throws(
        () => format('UPDATE t SET ?', [value], expandObjects),
        noColumnToSet
      );
    });
  }

  for (const { name, value, written } of otherTypes)
    it(`should write ${name} that owns a mark as its own type, never as a mark`, () => {
      const formatted = format('?', [value], {
        unsafe: { expandObjects: true },
        timezone: 'Z',
      });
      const escaped = escape(value, { timezone: 'Z' });
      const counted = isExpand(value);

      assert.strictEqual(formatted, written);
      assert.strictEqual(escaped, written);
      assert.strictEqual(counted, false);
    });

  for (const { name, value } of [
    ...lookalikes,
    ...lookalikesWithoutColumns,
    ...ordinaryValues,
  ])
    it(`should tell that ${name} is not a mark`, () => {
      assert.strictEqual(isExpand(value), false);
    });

  it('should never read a mark the value only inherits', () => {
    const inheritsMark: Record<string, unknown> = Object.create({
      get [MARK](): never {
        throw new Error('an inherited mark must never be read');
      },
      get value(): never {
        throw new Error('an inherited value must never be read');
      },
    });
    const inWhere = format('SELECT * FROM t WHERE ?', [inheritsMark]);
    const counted = isExpand(inheritsMark);

    assert.strictEqual(inWhere, "SELECT * FROM t WHERE '[object Object]'");
    assert.strictEqual(counted, false);
  });

  it('should keep an object that only looks expandable inert outside SET', () => {
    assert.strictEqual(
      format('DELETE FROM entries WHERE id = ?', [{ value: { id: true } }]),
      "DELETE FROM entries WHERE id = '[object Object]'"
    );
  });
});

describe('expand: a mark made by another copy or build of the package', () => {
  it('should expand a mark built by hand in the shape expand() returns', () => {
    const mark = { [MARK]: true, value: { id: 1 } };

    assert.strictEqual(
      format('SELECT * FROM users WHERE ?', [mark]),
      'SELECT * FROM users WHERE `id` = 1'
    );
    assert.strictEqual(escape(mark), '`id` = 1');
  });

  it('should tell that a mark built by hand in the shape expand() returns is a mark', () => {
    const mark = { [MARK]: true, value: { id: 1 } };

    assert.strictEqual(isExpand(mark), true);
  });

  it('should carry the mark as the registered symbol and the wrapped object itself', () => {
    const value = { id: 1 };
    const mark = expand(value, allColumns);

    assert.deepStrictEqual(Reflect.ownKeys(mark), ['value', MARK]);
    assert.strictEqual(Reflect.get(mark, MARK), true);
    assert.strictEqual(mark.value, value);
  });

  it('should hand another copy a mark that already holds only the allowed columns', () => {
    const mark = expand({ name: 'Ana', role: 'admin' }, { columns: ['name'] });
    const asAnotherCopyReadsIt = { [MARK]: true, value: mark.value };
    const statement = format('UPDATE users SET ?', [asAnotherCopyReadsIt]);

    assert.strictEqual(statement, "UPDATE users SET `name` = 'Ana'");
  });
});

describe('expand: only what a SET clause expands can be marked', () => {
  class Row {
    id = 1;
  }

  const withoutPrototype: Record<string, unknown> = Object.assign(
    Object.create(null),
    { id: 1 }
  );
  const refusal = {
    name: 'TypeError',
    message: 'argument value must be an object or a Map',
  };
  const temporalImplementations = [
    { source: 'the polyfill', Temporal: TemporalPolyfill },
    ...(globalThis.Temporal === undefined
      ? []
      : [{ source: 'the runtime', Temporal: globalThis.Temporal }]),
  ];
  const accepted = [
    { name: 'a plain object', value: { id: 1 } },
    { name: 'a Map', value: new Map([['id', 1]]) },
    { name: 'an object without a prototype', value: withoutPrototype },
    { name: 'a class instance', value: new Row() },
  ];
  const refused = [
    { name: 'a string', value: 'id = 1' },
    { name: 'a number', value: 1 },
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'an array', value: [{ id: 1 }] },
    { name: 'a Set', value: new Set([1]) },
    { name: 'a Date', value: new Date(0) },
    { name: 'a Buffer', value: Buffer.from('id') },
    { name: 'a Uint8Array', value: new Uint8Array([1]) },
    { name: 'a raw value', value: raw('NOW()') },
    { name: 'a marked value', value: expand({ id: 1 }, allColumns) },
    {
      name: 'an object owning the mark',
      value: { [MARK]: true, value: 'id = 1' },
    },
    ...temporalImplementations.flatMap(
      ({ source, Temporal: implementation }) => [
        {
          name: `a Temporal.Instant from ${source}`,
          value: implementation.Instant.from('2026-11-29T10:20:30.004Z'),
        },
        {
          name: `a Temporal.ZonedDateTime from ${source}`,
          value: implementation.Instant.from(
            '2026-11-29T10:20:30.004Z'
          ).toZonedDateTimeISO('+02:00'),
        },
        {
          name: `a Temporal.PlainDateTime from ${source}`,
          value: implementation.PlainDateTime.from('2026-11-29T10:20:30.004'),
        },
        {
          name: `a Temporal.PlainDate from ${source}`,
          value: implementation.PlainDate.from('2026-11-29'),
        },
        {
          name: `a Temporal.PlainTime from ${source}`,
          value: implementation.PlainTime.from('10:20:30'),
        },
        {
          name: `a Temporal.PlainYearMonth from ${source}`,
          value: implementation.PlainYearMonth.from('2026-11'),
        },
        {
          name: `a Temporal.PlainMonthDay from ${source}`,
          value: implementation.PlainMonthDay.from('11-29'),
        },
        {
          name: `a Temporal.Duration from ${source}`,
          value: implementation.Duration.from({ hours: 2, minutes: 30 }),
        },
      ]
    ),
  ];

  for (const { name, value } of accepted) {
    it(`should mark ${name}, which a SET clause expands`, () => {
      const unmarked = format('UPDATE t SET ?', [value], expandObjects);
      const marked = format('SELECT * FROM t WHERE ?', [
        expand(value, allColumns),
      ]);

      assert.strictEqual(unmarked, 'UPDATE t SET `id` = 1');
      assert.strictEqual(marked, 'SELECT * FROM t WHERE `id` = 1');
    });

    it(`should tell that ${name} is a mark only once marked, with or without columns`, () => {
      const unmarked = isExpand(value);
      const marked = isExpand(expand(value, allColumns));
      const limited = isExpand(expand(value, { columns: ['id'] }));

      assert.strictEqual(unmarked, false);
      assert.strictEqual(marked, true);
      assert.strictEqual(limited, true);
    });
  }

  for (const { name, value } of refused)
    it(`should refuse to mark ${name}, whatever columns it allows`, () => {
      // @ts-expect-error: testing a value expand() does not accept
      assert.throws(() => expand(value, allColumns), refusal);
      // @ts-expect-error: testing a value expand() does not accept
      assert.throws(() => expand(value, { columns: ['id'] }), refusal);
    });
});

describe('expand: only the allowed columns of a value expand', () => {
  const inheritsRole: Record<string, unknown> = Object.assign(
    Object.create({
      get role(): string {
        throw new Error('an inherited key must never be read');
      },
    }),
    { name: 'Ana' }
  );
  const leftOut = [
    {
      name: 'a key outside the allowed columns',
      sql: 'UPDATE users SET ? WHERE id = 1',
      value: { name: 'Ana', role: 'admin', is_admin: 1 },
      columns: ['name'],
      expected: "UPDATE users SET `name` = 'Ana' WHERE id = 1",
    },
    {
      name: 'a dotted key that reaches a joined table',
      sql: 'UPDATE users u JOIN accounts a ON a.user_id = u.id SET ? WHERE u.id = 1',
      value: { name: 'Ana', 'a.balance': 9999 },
      columns: ['name'],
      expected:
        "UPDATE users u JOIN accounts a ON a.user_id = u.id SET `name` = 'Ana' WHERE u.id = 1",
    },
    {
      name: 'a filter on a column outside the allowed columns',
      sql: 'SELECT id FROM users WHERE ?',
      value: { email: 'ana@example.com', password_hash: 'x' },
      columns: ['email'],
      expected: "SELECT id FROM users WHERE `email` = 'ana@example.com'",
    },
    {
      name: 'an allowed column the value lacks',
      sql: 'UPDATE users SET ? WHERE id = 1',
      value: { name: 'Ana' },
      columns: ['name', 'email'],
      expected: "UPDATE users SET `name` = 'Ana' WHERE id = 1",
    },
    {
      name: 'an allowed key the value only inherits',
      sql: 'UPDATE users SET ? WHERE id = 1',
      value: inheritsRole,
      columns: ['name', 'role'],
      expected: "UPDATE users SET `name` = 'Ana' WHERE id = 1",
    },
    {
      name: 'a key of a Map outside the allowed columns',
      sql: 'UPDATE users SET ? WHERE id = 1',
      value: new Map([
        ['name', 'Ana'],
        ['role', 'admin'],
      ]),
      columns: ['name'],
      expected: "UPDATE users SET `name` = 'Ana' WHERE id = 1",
    },
  ];
  const withHole: string[] = [];
  const invalidColumns = [
    { name: 'a string', columns: 'name', received: 'string' },
    {
      name: 'an array holding a number',
      columns: [1],
      received: 'number at index 0',
    },
    {
      name: 'an array with a hole',
      columns: withHole,
      received: 'undefined at index 0',
    },
    { name: 'null', columns: null, received: 'null' },
    { name: 'a Set', columns: new Set(['name']), received: 'object' },
  ];

  withHole[1] = 'name';

  for (const { name, sql, value, columns, expected } of leftOut)
    it(`should leave ${name} out of the statement`, () => {
      assert.strictEqual(format(sql, [expand(value, { columns })]), expected);
    });

  it('should leave a key outside the allowed columns out of what escape writes', () => {
    const body = { name: 'Ana', role: 'admin' };

    assert.strictEqual(
      escape(expand(body, { columns: ['name'] })),
      "`name` = 'Ana'"
    );
  });

  it('should expand the allowed columns in the order the code lists them', () => {
    const mark = expand(
      { email: 'ana@example.com', name: 'Ana' },
      { columns: ['name', 'email'] }
    );

    assert.strictEqual(
      format('UPDATE users SET ?', [mark]),
      "UPDATE users SET `name` = 'Ana', `email` = 'ana@example.com'"
    );
  });

  it('should expand only the columns it checked, whatever the array gives when read again', () => {
    const body = { name: 'Ana', role: 'admin' };
    const iteratesOtherNames = ['name'];
    const changesOnRead: string[] = [];
    let reads = 0;

    Object.defineProperty(iteratesOtherNames, Symbol.iterator, {
      value: () => ['role'].values(),
    });
    Object.defineProperty(changesOnRead, 0, {
      get: () => (reads++ === 0 ? 'name' : 'role'),
      enumerable: true,
    });

    const fromIterator = escape(expand(body, { columns: iteratesOtherNames }));
    const fromGetter = escape(expand(body, { columns: changesOnRead }));

    assert.strictEqual(fromIterator, "`name` = 'Ana'");
    assert.strictEqual(fromGetter, "`name` = 'Ana'");
  });

  it('should never read a key outside the allowed columns', () => {
    const body = {
      name: 'Ana',
      get role(): string {
        throw new Error('a key outside the allowed columns must never be read');
      },
    };
    const statement = format('UPDATE users SET ?', [
      expand(body, { columns: ['name'] }),
    ]);

    assert.strictEqual(statement, "UPDATE users SET `name` = 'Ana'");
  });

  for (const { name, columns, received } of invalidColumns)
    it(`should refuse ${name} as the allowed columns`, () => {
      assert.throws(
        // @ts-expect-error: testing allowed columns that are not an array of strings
        () => expand({ name: 'Ana' }, { columns }),
        {
          name: 'TypeError',
          message: `columns must be an array of strings, received ${received}`,
        }
      );
    });
});

describe('expand: the options name the columns to expand, read as strictly as the options of escape', () => {
  const body = { name: 'Ana', role: 'admin' };
  const notOptionsObject = (received: string) => ({
    name: 'TypeError',
    message: `argument options must be an object, received ${received}: pass the settings in one object, such as { columns: ['name', 'email'] }, instead of positional arguments, as the migration guide shows: ${migrationGuide}`,
  });
  const bothChoices = {
    name: 'TypeError',
    message:
      'argument options has both columns and unsafe.allColumns, which choose the keys to expand in two ways: pass only columns',
  };
  const withoutColumns = [
    { name: 'no options', options: undefined },
    { name: 'an empty object', options: {} },
    { name: 'columns set to undefined', options: { columns: undefined } },
    { name: 'an empty unsafe', options: { unsafe: {} } },
    {
      name: 'allColumns set to false',
      options: { unsafe: { allColumns: false } },
    },
    {
      name: 'allColumns set to undefined',
      options: { unsafe: { allColumns: undefined } },
    },
    {
      name: 'columns it only inherits',
      options: Object.create({ columns: ['name'] }),
    },
    {
      name: 'allColumns it only inherits',
      options: { unsafe: Object.create({ allColumns: true }) },
    },
  ];
  const rejected = [
    {
      name: 'the columns given as the second argument, as 1.x took them',
      options: ['name'],
      error: notOptionsObject('array'),
    },
    {
      name: 'null as the options',
      options: null,
      error: notOptionsObject('null'),
    },
    {
      name: 'both the columns and allColumns',
      options: { columns: ['name'], unsafe: { allColumns: true } },
      error: bothChoices,
    },
    {
      name: 'an unknown option',
      options: { column: ['name'] },
      error: unknownOption('column', 'columns and unsafe'),
    },
    {
      name: 'an option of escape',
      options: { columns: ['name'], timezone: 'Z' },
      error: unknownOption('timezone', 'columns and unsafe'),
    },
    {
      name: 'an unsafe use of escape',
      options: { columns: ['name'], unsafe: { expandObjects: true } },
      error: unknownUnsafeUse('expandObjects', 'allColumns'),
    },
    {
      name: 'a number as allColumns',
      options: { unsafe: { allColumns: 1 } },
      error: notBoolean('unsafe.allColumns', 'number'),
    },
    {
      name: 'a string as the unsafe uses',
      options: { unsafe: 'allColumns' },
      error: notObject('unsafe', 'string'),
    },
  ];

  for (const { name, options } of withoutColumns)
    it(`should throw for ${name}, which names no column to expand`, () => {
      assert.throws(callWith(expand, body, options), columnsNotGiven);
    });

  for (const { name, options, error } of rejected)
    it(`should throw for ${name}`, () => {
      assert.throws(callWith(expand, body, options), error);
    });

  it('should refuse in its types the options that name no column or choose the keys twice', () => {
    assert.throws(
      // @ts-expect-error: testing both ways of choosing the keys at once
      () => expand(body, { columns: ['name'], unsafe: { allColumns: true } }),
      bothChoices
    );
    assert.throws(
      // @ts-expect-error: testing unsafe uses that ask for no column
      () => expand(body, { unsafe: {} }),
      columnsNotGiven
    );
    assert.throws(
      // @ts-expect-error: testing unsafe uses that ask for no column
      () => expand(body, { unsafe: { allColumns: false } }),
      columnsNotGiven
    );
  });

  it('should expand only the columns given, and every own key with allColumns', () => {
    const limited = escape(expand(body, { columns: ['name'] }));
    const everyKey = escape(expand(body, allColumns));

    assert.strictEqual(limited, "`name` = 'Ana'");
    assert.strictEqual(everyKey, "`name` = 'Ana', `role` = 'admin'");
  });

  it('should read the columns and allColumns when they are not enumerable, and ignore symbol keys', () => {
    const columns: ExpandOptions = { columns: [] };
    const unsafe: ExpandUnsafeUses = { allColumns: true };

    Object.defineProperty(columns, 'columns', {
      value: ['name'],
      enumerable: false,
    });
    Object.defineProperty(unsafe, 'allColumns', { enumerable: false });

    const limited = escape(expand(body, columns));
    const everyKey = escape(expand(body, { unsafe }));
    const withSymbol = escape(
      expand(body, { columns: ['name'], [Symbol('columns')]: ['role'] })
    );

    assert.strictEqual(limited, "`name` = 'Ana'");
    assert.strictEqual(everyKey, "`name` = 'Ana', `role` = 'admin'");
    assert.strictEqual(withSymbol, "`name` = 'Ana'");
  });

  it('should check the value before the options', () => {
    assert.throws(callWith(expand, 'name = 1'), {
      name: 'TypeError',
      message: 'argument value must be an object or a Map',
    });
  });
});

describe('expand: a mark with no column to set is refused instead of expanding to nothing', () => {
  const marks = [
    { name: 'an empty object', mark: expand({}, allColumns) },
    { name: 'an empty Map', mark: expand(new Map(), allColumns) },
    {
      name: 'an object holding only functions',
      mark: expand({ fn: () => {} }, allColumns),
    },
    {
      name: 'a value holding none of the allowed columns',
      mark: expand({ role: 'admin' }, { columns: ['name'] }),
    },
    {
      name: 'a Map holding none of the allowed columns',
      mark: expand(new Map([['role', 'admin']]), { columns: ['name'] }),
    },
    {
      name: 'a value with no allowed column',
      mark: expand({ name: 'Ana' }, { columns: [] }),
    },
  ];
  const writers = [
    {
      name: 'format with expandObjects',
      write: (mark: Expand) =>
        format('UPDATE users SET ? WHERE id = 1', [mark], expandObjects),
    },
    {
      name: 'format while it stringifies objects',
      write: (mark: Expand) =>
        format('UPDATE users SET ? WHERE id = 1', [mark]),
    },
    {
      name: 'escape with expandObjects',
      write: (mark: Expand) => escape(mark, expandObjects),
    },
    {
      name: 'escape while it stringifies objects',
      write: (mark: Expand) => escape(mark),
    },
  ];

  for (const { name, mark } of marks) {
    for (const writer of writers)
      it(`should refuse ${name} written by ${writer.name}`, () => {
        assert.throws(() => writer.write(mark), noColumnToSet);
      });

    it(`should tell that ${name}, which has no column to set, is still a mark`, () => {
      assert.strictEqual(isExpand(mark), true);
    });
  }

  it('should expand a column the marked object gains after it was marked', () => {
    const body: Record<string, unknown> = {};
    const mark = expand(body, allColumns);

    body.name = 'Ana';

    const statement = format('UPDATE users SET ?', [mark]);

    assert.strictEqual(statement, "UPDATE users SET `name` = 'Ana'");
  });
});
