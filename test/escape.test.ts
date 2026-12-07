import type { EscapeOptions } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { escape, expand } from '../src/index.ts';
import { aroundFirstDifference } from './__utils__/aroundFirstDifference.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';
import { noTextToWrite } from './__utils__/noTextToWrite.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };

describe('escape: a string escapes each character that needs it in every SQL mode, however long', () => {
  type Written = { unit: string; literal: (body: string) => string };

  const quoted = (unit: string): Written => ({
    unit,
    literal: (body) => `'${body}'`,
  });
  const replacingBackslashes = (unit: string): Written => ({
    unit,
    literal: (body) => `REPLACE('${body}', '\\%', LEFT('\\%', 1))`,
  });
  const characters = [
    {
      name: 'a NUL character',
      character: '\0',
      withBackslashEscapes: quoted('\\0'),
      withoutBackslashEscapes: quoted('\0'),
    },
    {
      name: 'a backspace',
      character: '\b',
      withBackslashEscapes: quoted('\\b'),
      withoutBackslashEscapes: quoted('\b'),
    },
    {
      name: 'a tab',
      character: '\t',
      withBackslashEscapes: quoted('\\t'),
      withoutBackslashEscapes: quoted('\t'),
    },
    {
      name: 'a line feed',
      character: '\n',
      withBackslashEscapes: quoted('\\n'),
      withoutBackslashEscapes: quoted('\n'),
    },
    {
      name: 'a carriage return',
      character: '\r',
      withBackslashEscapes: quoted('\\r'),
      withoutBackslashEscapes: quoted('\r'),
    },
    {
      name: 'a Control+Z',
      character: '\x1a',
      withBackslashEscapes: quoted('\\Z'),
      withoutBackslashEscapes: quoted('\x1a'),
    },
    {
      name: 'a quote',
      character: "'",
      withBackslashEscapes: quoted("\\'"),
      withoutBackslashEscapes: quoted("''"),
    },
    {
      name: 'a double quote',
      character: '"',
      withBackslashEscapes: quoted('\\"'),
      withoutBackslashEscapes: quoted('"'),
    },
    {
      name: 'a backslash',
      character: '\\',
      withBackslashEscapes: quoted('\\\\'),
      withoutBackslashEscapes: replacingBackslashes('\\%'),
    },
  ];
  const layouts = [
    {
      name: 'at the start, the middle, and the end of a string of several hundred characters',
      place: (text: string) => [text, text, text].join('a'.repeat(150)),
    },
    {
      name: 'at the start, the middle, and the end of a string of tens of thousands of characters',
      place: (text: string) => [text, text, text].join('a'.repeat(15_000)),
    },
    {
      name: 'as every character of a string past two blocks of 4,096 characters',
      place: (text: string) => text.repeat(10_000),
    },
    {
      name: 'as every fourth character of a string past two blocks of 4,096 characters',
      place: (text: string) => `${text}abc`.repeat(2500),
    },
  ];
  const everyCharacterInTurn = '\0\b\t\n\r\x1a\'"\\'.repeat(1112);
  const everyCharacterEscaped = `'${'\\0\\b\\t\\n\\r\\Z\\\'\\"\\\\'.repeat(1112)}'`;
  const everyCharacterWithoutBackslashEscapes = `REPLACE('${"\0\b\t\n\r\x1a''\"\\%".repeat(1112)}', '\\%', LEFT('\\%', 1))`;
  const sqlModes = [
    {
      name: 'with the SQL mode left out',
      sqlMode: undefined,
      escaping: 'withBackslashEscapes',
      everyCharacter: everyCharacterEscaped,
    },
    {
      name: 'with ansiQuotes',
      sqlMode: { ansiQuotes: true },
      escaping: 'withBackslashEscapes',
      everyCharacter: everyCharacterEscaped,
    },
    {
      name: 'with noBackslashEscapes',
      sqlMode: { noBackslashEscapes: true },
      escaping: 'withoutBackslashEscapes',
      everyCharacter: everyCharacterWithoutBackslashEscapes,
    },
    {
      name: 'with ansiQuotes and noBackslashEscapes',
      sqlMode: { ansiQuotes: true, noBackslashEscapes: true },
      escaping: 'withoutBackslashEscapes',
      everyCharacter: everyCharacterWithoutBackslashEscapes,
    },
  ] as const;

  for (const { name: mode, sqlMode, escaping, everyCharacter } of sqlModes) {
    for (const { name, character, ...written } of characters)
      for (const { name: layout, place } of layouts)
        it(`should escape ${name} ${layout}, ${mode}`, () => {
          const { unit, literal } = written[escaping];
          const { actual, expected, where } = aroundFirstDifference(
            escape(place(character), { sqlMode }),
            literal(place(unit))
          );

          assert.strictEqual(actual, expected, where);
        });

    it(`should escape every character that needs it, in turn, in a string past two blocks of 4,096 characters, ${mode}`, () => {
      const { actual, expected, where } = aroundFirstDifference(
        escape(everyCharacterInTurn, { sqlMode }),
        everyCharacter
      );

      assert.strictEqual(actual, expected, where);
    });
  }
});

describe('escape: an object not marked with expand stays one quoted string', () => {
  const value = { password: 1 };
  const expected = "'[object Object]'";

  it('should stringify object when expandObjects is left out or undefined', () => {
    const leftOut = escape(value);
    const undefinedUse = escape(value, {
      unsafe: { expandObjects: undefined },
    });
    const emptyUnsafe = escape(value, { unsafe: {} });

    assert.strictEqual(leftOut, expected);
    assert.strictEqual(undefinedUse, expected);
    assert.strictEqual(emptyUnsafe, expected);
  });

  it('should stringify object when expandObjects is false', () => {
    assert.strictEqual(
      escape(value, { unsafe: { expandObjects: false } }),
      expected
    );
  });

  it('should stringify a Map by default', () => {
    assert.strictEqual(escape(new Map([['password', 1]])), "'[object Map]'");
  });
});

describe('escape: an object expands into key = value pairs only with expandObjects', () => {
  it('should expand single key-value pair', () => {
    assert.strictEqual(
      escape({ name: 'foo' }, expandObjects),
      "`name` = 'foo'"
    );
  });

  it('should expand multiple key-value pairs', () => {
    assert.strictEqual(
      escape({ name: 'foo', email: 'bar@test.com' }, expandObjects),
      "`name` = 'foo', `email` = 'bar@test.com'"
    );
  });

  it('should expand mixed value types', () => {
    assert.strictEqual(
      escape({ name: 'foo', active: true, age: 30 }, expandObjects),
      "`name` = 'foo', `active` = true, `age` = 30"
    );
  });

  it('should skip function values', () => {
    assert.strictEqual(
      escape({ name: 'foo', fn: () => {} }, expandObjects),
      "`name` = 'foo'"
    );
  });

  it('should skip function values inside a Map', () => {
    const value = new Map<string, string | (() => void)>([
      ['name', 'foo'],
      ['fn', () => {}],
    ]);
    // @ts-expect-error: testing a function value inside a Map at runtime
    const actual = escape(value, expandObjects);

    assert.strictEqual(actual, "`name` = 'foo'");
  });

  it('should skip inherited properties', () => {
    const value = { own: 1 };

    Object.setPrototypeOf(value, { inherited: 2 });

    const actual = escape(value, expandObjects);

    assert.strictEqual(actual, '`own` = 1');
  });

  it('should expand none of these objects by default, writing each as one quoted string', () => {
    const map = new Map([['name', 'foo']]);
    const inheriting = { own: 1 };

    Object.setPrototypeOf(inheriting, { inherited: 2 });

    const written = [
      escape({ name: 'foo' }),
      escape({ name: 'foo', email: 'bar@test.com' }),
      escape({ name: 'foo', fn: () => {} }),
      escape(map),
      escape(inheriting),
    ];

    assert.deepStrictEqual(written, [
      "'[object Object]'",
      "'[object Object]'",
      "'[object Object]'",
      "'[object Map]'",
      "'[object Object]'",
    ]);
  });
});

describe('escape: an object with no column to set is refused only when expandObjects expands it', () => {
  const onlyInherited: Record<string, unknown> = Object.create({
    inherited: 1,
  });
  const withoutColumns = [
    { name: 'an empty object', value: {}, stringified: "'[object Object]'" },
    { name: 'an empty Map', value: new Map(), stringified: "'[object Map]'" },
    {
      name: 'an object holding only functions',
      value: { fn: () => {} },
      stringified: "'[object Object]'",
    },
    {
      name: 'an object holding only inherited keys',
      value: onlyInherited,
      stringified: "'[object Object]'",
    },
  ];

  for (const { name, value, stringified } of withoutColumns) {
    it(`should refuse ${name} when expandObjects is true`, () => {
      assert.throws(() => escape(value, expandObjects), noColumnToSet);
    });

    it(`should stringify ${name} by default`, () => {
      assert.strictEqual(escape(value), stringified);
    });
  }
});

describe('escape: an object with no string form throws a TypeError that says so, wherever its text is written', () => {
  const ownError = new RangeError("the object's own conversion failed");
  const positions: {
    name: string;
    write: (value: Record<string, unknown>) => string;
  }[] = [
    { name: 'stringified', write: (value) => escape(value) },
    { name: 'in an array', write: (value) => escape([1, value]) },
    { name: 'in a nested array', write: (value) => escape([[1, value]]) },
    { name: 'in a Set', write: (value) => escape(new Set([1, value])) },
    {
      name: 'as the value of an expanded object',
      write: (value) => escape({ a: value }, expandObjects),
    },
    {
      name: 'as the value of an expanded Map',
      write: (value) => escape(new Map([['a', value]]), expandObjects),
    },
    {
      name: 'as the value of an expand mark',
      write: (value) =>
        escape(expand({ a: value }, { unsafe: { allColumns: true } })),
    },
    {
      name: 'as the value of a column an expand mark names',
      write: (value) => escape(expand({ a: value }, { columns: ['a'] })),
    },
  ];
  const written = [
    {
      name: 'an object without a prototype that has its own valueOf',
      write: () => escape(withoutPrototype({ valueOf: () => 7 })),
      expected: "'7'",
    },
    {
      name: 'an object without a prototype that has its own Symbol.toPrimitive',
      write: () =>
        escape(withoutPrototype({ [Symbol.toPrimitive]: () => 'prim' })),
      expected: "'prim'",
    },
    {
      name: 'an object without a prototype expanded into its keys',
      write: () => escape(withoutPrototype({ id: 1 }), expandObjects),
      expected: '`id` = 1',
    },
    {
      name: 'a JSON object whose toString is not a function expanded into its keys',
      write: () => escape(JSON.parse('{"toString":"x","a":1}'), expandObjects),
      expected: "`toString` = 'x', `a` = 1",
    },
  ];
  const ownConversions = [
    {
      name: 'toString',
      value: {
        toString: (): string => {
          throw ownError;
        },
      },
    },
    {
      name: 'valueOf',
      value: withoutPrototype({
        valueOf: (): number => {
          throw ownError;
        },
      }),
    },
    {
      name: 'Symbol.toPrimitive',
      value: withoutPrototype({
        [Symbol.toPrimitive]: (): string => {
          throw ownError;
        },
      }),
    },
  ];

  for (const { name: position, write } of positions)
    for (const { name, value } of withoutStringForm)
      it(`should throw for ${name} ${position}`, () => {
        assert.throws(() => write(value), noTextToWrite);
      });

  for (const { name, write, expected } of written)
    it(`should still write ${name}`, () => {
      const actual = write();

      assert.strictEqual(actual, expected);
    });

  for (const { name, value } of ownConversions)
    it(`should pass on the error thrown by the object's own ${name} unchanged`, () => {
      assert.throws(
        () => escape(value),
        (error) => error === ownError
      );
    });

  it("should pass on the error thrown by the object's own toString getter unchanged, even when reading it again throws another", () => {
    const laterReadError = new RangeError('a later read of toString failed');
    let reads = 0;
    const value = {
      get toString(): () => string {
        throw reads++ === 0 ? ownError : laterReadError;
      },
    };

    assert.throws(
      () => escape(value),
      (error) => error === ownError
    );
  });
});
