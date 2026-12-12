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

describe('Converted text: a Buffer is written as the hex of its bytes, whatever its own toString returns', () => {
  const texts = [
    { name: 'text with a quote', make: () => "b'c" },
    {
      name: 'an object whose text changes',
      make: () => textThatChanges('78', "b'c"),
    },
  ];
  const writes = [
    {
      name: 'through escape',
      write: (buffer: Buffer) => escape(buffer),
      expected: "X'78'",
    },
    {
      name: 'through escape when backslashes are not escapes',
      write: (buffer: Buffer) =>
        escape(buffer, undefined, undefined, noBackslashEscapes),
      expected: "X'78'",
    },
    {
      name: 'right after a name',
      write: (buffer: Buffer) => format('SELECT a?', [buffer]),
      expected: "SELECT aX'78'",
    },
    {
      name: 'right after a name when backslashes are not escapes',
      write: (buffer: Buffer) =>
        format('SELECT a?', [buffer], undefined, undefined, noBackslashEscapes),
      expected: "SELECT aX'78'",
    },
  ];

  for (const text of texts)
    for (const { name, write, expected } of writes)
      it(`should write a Buffer whose toString returns ${text.name} as the hex of its bytes, ${name}`, () => {
        const buffer = convertingTo(Buffer.from('x'), text.make());
        const actual = write(buffer);

        assert.strictEqual(actual, expected);
      });
});
