import type { SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { escape, expand } from '../src/index.ts';
import { format } from './__utils__/format.ts';
import { passesFor } from './__utils__/passesFor.ts';
import { thrownBy } from './__utils__/thrownBy.ts';

const expandObjects = { unsafe: { expandObjects: true } };
const allColumns = { unsafe: { allColumns: true } } as const;

const writers: readonly {
  readonly name: string;
  readonly write: (value: SqlValue) => unknown;
}[] = [
  { name: 'escape', write: (value) => escape(value) },
  { name: 'format', write: (value) => format('SELECT ?', [value]) },
  {
    name: 'format with expandObjects',
    write: (value) => format('SELECT ?', [value], expandObjects),
  },
  {
    name: 'format at column = ? in a SET clause',
    write: (value) => format('UPDATE t SET a = ?', [value]),
  },
  { name: 'a list', write: (value) => escape([value]) },
  {
    name: 'an expanded object',
    write: (value) => escape(expand({ a: value }, allColumns)),
  },
];

// A TypeError, as the built-ins throw, so only its message tells it from their refusal
const throwOwnError = (): never => {
  throw new TypeError('own error');
};

const messageAndCodeOf = (thrown: unknown): unknown =>
  thrown instanceof TypeError
    ? { message: thrown.message, hasCode: 'code' in thrown }
    : thrown;

/** Reads a key of the collection behind a proxy as reactive state does: a method runs against that collection. */
const readBound = (target: object, key: PropertyKey): unknown => {
  const value: unknown = Reflect.get(target, key, target);

  return typeof value === 'function' ? value.bind(target) : value;
};

/** Proxies of a Set or a Map, as reactive state hands them out: each method and the size run against the collection behind the proxy. */
const reactive = <Collection extends object>(
  collection: Collection
): Collection => new Proxy<Collection>(collection, { get: readBound });

/** A proxy of a real Set or Map whose handler throws when the key is read. */
const failingOn = <Collection extends object>(
  collection: Collection,
  failingKey: PropertyKey
): Collection =>
  new Proxy(collection, {
    get: (target, key) =>
      key === failingKey ? throwOwnError() : readBound(target, key),
  });

describe('Imitated types: an object that passes for a Date without being one is refused wherever it is written as a value', () => {
  const methodsOfDate = {
    getFullYear: () => 2026,
    getMonth: () => 0,
    getDate: () => 2,
    getHours: () => 3,
    getMinutes: () => 4,
    getSeconds: () => 5,
    getMilliseconds: () => 6,
  };
  const imitations = [
    {
      name: 'an object tagged as a Date',
      make: (): SqlValue => ({ [Symbol.toStringTag]: 'Date' }),
    },
    {
      name: 'an object tagged as a Date that has the methods of one',
      make: (): SqlValue => ({
        [Symbol.toStringTag]: 'Date',
        getTime: () => 0,
        ...methodsOfDate,
      }),
    },
    {
      name: 'an object tagged as a Date that has the methods of one and gives the built-in getTime only on its first read',
      make: (): SqlValue => {
        let reads = 0;

        return {
          [Symbol.toStringTag]: 'Date',
          get getTime() {
            reads++;

            return reads === 1 ? Date.prototype.getTime : () => 0;
          },
          ...methodsOfDate,
        };
      },
    },
    {
      name: 'an object that inherits from Date.prototype and is tagged as a Date',
      make: (): SqlValue =>
        Object.defineProperty(
          Object.create(Date.prototype),
          Symbol.toStringTag,
          { value: 'Date' }
        ),
    },
  ];

  for (const { name: writer, write } of writers)
    for (const { name, make } of imitations)
      it(`should refuse ${name} in ${writer}`, () => {
        assert.throws(() => write(make()), passesFor('Date'));
      });

  it("should read the time of a real Date through a getTime of the Date's own", () => {
    const date = Object.defineProperty(new Date(0), 'getTime', {
      value: () => Number.NaN,
    });
    const written = escape(date);

    assert.strictEqual(written, 'NULL');
  });
});

describe('Imitated types: a Set or a Map is refused where Set.prototype or Map.prototype refuses it, and every error of its own passes through as it is', () => {
  const ownErrors = [
    {
      name: 'a proxy of a Set whose handler throws for its iterator',
      write: () => escape(failingOn(new Set([1]), Symbol.iterator)),
    },
    {
      name: 'a proxy of a Set whose handler throws for its size',
      write: () =>
        format('UPDATE t SET a = ?', [failingOn(new Set(['a']), 'size')]),
    },
    {
      name: 'a Set whose own iterator throws',
      write: () =>
        escape(
          Object.defineProperty(new Set([1]), Symbol.iterator, {
            value: throwOwnError,
          })
        ),
    },
    {
      name: 'an object that inherits from Set.prototype and whose own iterator throws',
      write: () =>
        escape(
          Object.assign(Object.create(Set.prototype), {
            [Symbol.iterator]: throwOwnError,
          })
        ),
    },
    {
      name: 'a proxy of a Map whose handler throws for its iterator',
      write: () =>
        format(
          'UPDATE t SET ?',
          [failingOn(new Map([['a', 1]]), Symbol.iterator)],
          expandObjects
        ),
    },
    {
      name: 'a proxy of a Map whose handler throws for has',
      write: () =>
        expand(failingOn(new Map([['a', 1]]), 'has'), { columns: ['a'] }),
    },
    {
      name: 'a Map whose own has throws',
      write: () =>
        expand(
          Object.defineProperty(new Map([['a', 1]]), 'has', {
            value: throwOwnError,
          }),
          { columns: ['a'] }
        ),
    },
    {
      name: 'an object that inherits from Map.prototype and whose own iterator throws',
      write: () =>
        escape(
          Object.assign(Object.create(Map.prototype), {
            [Symbol.iterator]: throwOwnError,
          }),
          expandObjects
        ),
    },
    {
      name: 'a value of a proxied Set whose toString throws',
      write: () => escape(reactive(new Set([{ toString: throwOwnError }]))),
    },
    {
      name: 'a value of a proxied Map whose toString throws',
      write: () =>
        escape(
          expand(
            reactive(
              new Map<string, SqlValue>([['a', { toString: throwOwnError }]])
            ),
            allColumns
          )
        ),
    },
  ];

  it('should write a proxy of a Set through its handler, and refuse an object that only inherits from Set.prototype', () => {
    const imitation = Object.create(Set.prototype);
    const iteratingImitation = Object.assign(Object.create(Set.prototype), {
      *[Symbol.iterator]() {
        yield 'a';
        yield 'b';
      },
    });
    const written = [
      escape(reactive(new Set([1, 'a']))),
      format('SELECT * FROM t WHERE id IN (?)', [reactive(new Set([1, 'a']))]),
      format('UPDATE t SET a = ?', [reactive(new Set(['a']))]),
    ];

    assert.deepStrictEqual(written, [
      "1, 'a'",
      "SELECT * FROM t WHERE id IN (1, 'a')",
      "UPDATE t SET a = 'a'",
    ]);
    assert.throws(() => escape(imitation), passesFor('Set'));
    assert.throws(
      () => format('SELECT * FROM t WHERE id IN (?)', [imitation]),
      passesFor('Set')
    );
    assert.throws(() => escape(new Proxy(new Set(), {})), passesFor('Set'));
    assert.throws(
      () => format('UPDATE t SET a = ?', [iteratingImitation]),
      passesFor('Set')
    );
  });

  it('should write a proxy of a Map through its handler, and refuse an object that only inherits from Map.prototype', () => {
    const imitation = Object.create(Map.prototype);
    const entries = (): Map<string, SqlValue> =>
      reactive(
        new Map<string, SqlValue>([
          ['a', 1],
          ['b', "it's"],
        ])
      );
    const written = [
      escape(expand(entries(), { columns: ['a', 'b'] })),
      escape(expand(entries(), allColumns)),
      format('UPDATE t SET ?', [entries()], expandObjects),
    ];

    assert.deepStrictEqual(written, [
      "`a` = 1, `b` = 'it\\'s'",
      "`a` = 1, `b` = 'it\\'s'",
      "UPDATE t SET `a` = 1, `b` = 'it\\'s'",
    ]);
    assert.throws(
      () => expand(imitation, { columns: ['a'] }),
      passesFor('argument Map')
    );
    assert.throws(
      () => escape(expand(imitation, allColumns)),
      passesFor('Map')
    );
    assert.throws(
      () => format('UPDATE t SET ?', [imitation], expandObjects),
      passesFor('Map')
    );
    assert.throws(
      () => escape(expand(new Proxy(new Map(), {}), allColumns)),
      passesFor('Map')
    );
  });

  for (const { name, write } of ownErrors)
    it(`should let the error of ${name} pass through as it is, with no code`, () => {
      const thrown = messageAndCodeOf(thrownBy(write));

      assert.deepStrictEqual(thrown, { message: 'own error', hasCode: false });
    });

  it('should let the error of a value of a proxied Map that misuses Map.prototype pass through as it is', () => {
    const misuse = () =>
      Map.prototype.get.call(Object.create(Map.prototype), 'a');
    const refusal = messageAndCodeOf(thrownBy(misuse));
    const map = reactive(
      new Map<string, SqlValue>([['a', { toString: () => String(misuse()) }]])
    );
    const thrownByMark = messageAndCodeOf(
      thrownBy(() => escape(expand(map, allColumns)))
    );
    const thrownByObject = messageAndCodeOf(
      thrownBy(() => format('UPDATE t SET ?', [map], expandObjects))
    );

    assert.deepStrictEqual([thrownByMark, thrownByObject], [refusal, refusal]);
  });
});
