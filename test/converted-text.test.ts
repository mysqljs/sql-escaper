import type { SqlMode, SqlValue } from '../src/index.ts';
import { Buffer } from 'node:buffer';
import { Temporal as TemporalPolyfill } from '@js-temporal/polyfill';
import { assert, describe, it } from 'poku';
import { escape, format } from '../src/index.ts';

const Temporal = globalThis.Temporal ?? TemporalPolyfill;

const noBackslashEscapes: SqlMode = { noBackslashEscapes: true };

const textThatChanges = (first: string, later: string): object => {
  let reads = 0;

  return { toString: () => (reads++ === 0 ? first : later) };
};

const convertingTo = <Value extends object>(value: Value, text: unknown) =>
  Object.assign(value, { toString: () => text });

const withOwn = <Value extends object>(
  value: Value,
  key: string,
  own: unknown
): Value =>
  Object.defineProperty(value, key, {
    value: own,
    configurable: true,
    writable: true,
  });

const withLengthThatGrows = <Value extends Uint8Array>(
  bytes: Value,
  readsBeforeGrowing: number
): Value => {
  let reads = 0;

  return Object.defineProperty(bytes, 'length', {
    configurable: true,
    get: () => (++reads <= readsBeforeGrowing ? 2 : 4096),
  });
};

const withPrototypeOf = <Value extends object>(
  value: Value,
  overrides: PropertyDescriptorMap
): Value =>
  Object.setPrototypeOf(
    value,
    Object.create(Object.getPrototypeOf(value), overrides)
  );

describe('Converted text: a Temporal whose toString returns an object is escaped and written from one reading of its text', () => {
  const values = [
    {
      name: 'a Temporal.PlainDate',
      make: () =>
        convertingTo(
          Temporal.PlainDate.from('2026-11-29'),
          textThatChanges('2026-11-29', "b'c")
        ),
      written: "'2026-11-29'",
    },
    {
      name: 'a Temporal.PlainDateTime',
      make: () =>
        convertingTo(
          Temporal.PlainDateTime.from('2026-11-29T10:20:30'),
          textThatChanges('2026-11-29T10:20:30', "b'c")
        ),
      written: "'2026-11-29 10:20:30'",
    },
  ];

  for (const { name, make, written } of values) {
    it(`should escape ${name} from one reading of its text`, () => {
      const actual = escape(make());

      assert.strictEqual(actual, written);
    });

    it(`should format ${name} from one reading of its text`, () => {
      const actual = format('SELECT ?', [make()]);

      assert.strictEqual(actual, `SELECT ${written}`);
    });
  }

  it('should escape a Temporal from one reading of its text when backslashes are not escapes', () => {
    const date = convertingTo(
      Temporal.PlainDate.from('2026-11-29'),
      textThatChanges('2026-11-29', "b'c")
    );
    const actual = escape(date, undefined, undefined, noBackslashEscapes);

    assert.strictEqual(actual, "'2026-11-29'");
  });
});

describe('Converted text: a Temporal whose toString returns a symbol is written as the escaped text of the symbol', () => {
  const values = [
    {
      name: 'a Temporal.PlainDate',
      make: () =>
        convertingTo(Temporal.PlainDate.from('2026-11-29'), Symbol('x')),
    },
    {
      name: 'a Temporal.PlainDateTime',
      make: () =>
        convertingTo(
          Temporal.PlainDateTime.from('2026-11-29T10:20:30'),
          Symbol('x')
        ),
    },
  ];
  const writes = [
    {
      name: 'through escape',
      write: (value: SqlValue) => escape(value),
      expected: "'Symbol(x)'",
    },
    {
      name: 'through escape when backslashes are not escapes',
      write: (value: SqlValue) =>
        escape(value, undefined, undefined, noBackslashEscapes),
      expected: "'Symbol(x)'",
    },
    {
      name: 'through format',
      write: (value: SqlValue) => format('SELECT ?', [value]),
      expected: "SELECT 'Symbol(x)'",
    },
    {
      name: 'through format when backslashes are not escapes',
      write: (value: SqlValue) =>
        format('SELECT ?', [value], undefined, undefined, noBackslashEscapes),
      expected: "SELECT 'Symbol(x)'",
    },
  ];

  for (const value of values)
    for (const { name, write, expected } of writes)
      it(`should write ${value.name} whose toString returns a symbol as the text of the symbol, ${name}`, () => {
        const actual = write(value.make());

        assert.strictEqual(actual, expected);
      });
});

describe('Converted text: a Buffer or a Uint8Array is written as the hex of the bytes it holds, whatever it carries of its own', () => {
  class BytesWithMethods extends Uint8Array {}

  Object.defineProperties(BytesWithMethods.prototype, {
    hexSlice: { value: () => "b'c" },
    toString: { value: () => "b'c" },
  });

  const values = [
    {
      name: 'a Buffer that carries nothing of its own',
      make: () => Buffer.from('xy'),
    },
    {
      name: 'a Uint8Array that carries nothing of its own',
      make: () => new Uint8Array([0x78, 0x79]),
    },
    {
      name: 'a Buffer whose toString returns text with a quote',
      make: () => withOwn(Buffer.from('xy'), 'toString', () => "b'c"),
    },
    {
      name: 'a Buffer whose hexSlice returns text with a quote',
      make: () => withOwn(Buffer.from('xy'), 'hexSlice', () => "b'c"),
    },
    {
      name: 'a Buffer whose hexSlice returns other hex digits',
      make: () => withOwn(Buffer.from('xy'), 'hexSlice', () => 'ab'),
    },
    {
      name: 'a Buffer whose length is shorter than its bytes',
      make: () => withOwn(Buffer.from('xy'), 'length', 1),
    },
    {
      name: 'a Buffer whose length is longer than its bytes',
      make: () => withOwn(Buffer.from('xy'), 'length', 99),
    },
    {
      name: 'a Buffer whose byteLength is shorter than its bytes',
      make: () => withOwn(Buffer.from('xy'), 'byteLength', 1),
    },
    {
      name: 'a Buffer whose byteLength is longer than its bytes',
      make: () => withOwn(Buffer.from('xy'), 'byteLength', 99),
    },
    {
      name: 'a Buffer whose valueOf returns text with a quote',
      make: () => withOwn(Buffer.from('xy'), 'valueOf', () => "b'c"),
    },
    {
      name: 'a Buffer whose length grows after it is read',
      make: () => withLengthThatGrows(Buffer.from('xy'), 2),
    },
    {
      name: 'a Buffer whose prototype carries a hexSlice and a length',
      make: () =>
        withPrototypeOf(Buffer.from('xy'), {
          hexSlice: { value: () => "b'c" },
          length: { get: () => 99 },
        }),
    },
    {
      name: 'a Uint8Array whose valueOf returns text with a quote',
      make: () => withOwn(new Uint8Array([0x78, 0x79]), 'valueOf', () => "b'c"),
    },
    {
      name: 'a Uint8Array whose byteLength is shorter than its bytes',
      make: () => withOwn(new Uint8Array([0x78, 0x79]), 'byteLength', 1),
    },
    {
      name: 'a Uint8Array whose byteLength is longer than its bytes',
      make: () => withOwn(new Uint8Array([0x78, 0x79]), 'byteLength', 99),
    },
    {
      name: 'a Uint8Array whose length grows after it is read',
      make: () => withLengthThatGrows(new Uint8Array([0x78, 0x79]), 2),
    },
    {
      name: 'a Uint8Array subclass with a toString and a hexSlice of its own',
      make: () => new BytesWithMethods([0x78, 0x79]),
    },
  ];
  const refused = [
    {
      name: 'a proxy of a Buffer',
      make: () => new Proxy(Buffer.from('xy'), {}),
    },
    {
      name: 'a proxy of a Uint8Array',
      make: () => new Proxy(new Uint8Array([0x78, 0x79]), {}),
    },
    {
      name: 'an object that only inherits from Buffer.prototype',
      make: () => Object.create(Buffer.prototype),
    },
    {
      name: 'a Uint16Array that passes for a Uint8Array',
      make: () =>
        Object.setPrototypeOf(new Uint16Array([0x7978]), Uint8Array.prototype),
    },
    {
      name: 'a Uint16Array that passes for a Buffer',
      make: () =>
        Object.setPrototypeOf(new Uint16Array([0x7978]), Buffer.prototype),
    },
  ];
  const writes = [
    {
      name: 'through escape',
      write: (bytes: Uint8Array) => escape(bytes),
      expected: "X'7879'",
    },
    {
      name: 'through escape when backslashes are not escapes',
      write: (bytes: Uint8Array) =>
        escape(bytes, undefined, undefined, noBackslashEscapes),
      expected: "X'7879'",
    },
    {
      name: 'right after a name',
      write: (bytes: Uint8Array) => format('SELECT a?', [bytes]),
      expected: "SELECT aX'7879'",
    },
    {
      name: 'right after a name when backslashes are not escapes',
      write: (bytes: Uint8Array) =>
        format('SELECT a?', [bytes], undefined, undefined, noBackslashEscapes),
      expected: "SELECT aX'7879'",
    },
  ];

  for (const value of values)
    for (const { name, write, expected } of writes)
      it(`should write ${value.name} as the hex of its bytes, ${name}`, () => {
        const actual = write(value.make());

        assert.strictEqual(actual, expected);
      });

  for (const value of refused)
    for (const { name, write } of writes)
      it(`should refuse ${value.name} with a TypeError, ${name}`, () => {
        assert.throws(() => write(value.make()), TypeError);
      });
});

describe('Converted text: a Uint8Array whose length grows after it is read writes exactly its own bytes', () => {
  const readsBeforeGrowing = [1, 2, 3, 4];

  for (const reads of readsBeforeGrowing)
    it(`should write exactly the two bytes a Uint8Array holds when its length grows after ${reads} reads`, () => {
      const marker = Buffer.from('plain marker '.repeat(64));
      const actual = escape(
        withLengthThatGrows(new Uint8Array([0x78, 0x79]), reads)
      );

      assert.strictEqual(actual, "X'7879'");
      assert.strictEqual(actual.includes(marker.toString('hex', 0, 12)), false);
    });
});
