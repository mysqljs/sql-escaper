import type { EscapeOptions } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { arrayToList, escape, expand, objectToValues } from '../src/index.ts';
import { noColumnToSet } from './__utils__/noColumnToSet.ts';
import { notBoolean } from './__utils__/notBoolean.ts';
import { noTextToWrite } from './__utils__/noTextToWrite.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

describe("Can't bypass via object injection using escape directly", () => {
  const value = { password: 1 };
  const expected = "'[object Object]'";

  it('should stringify object when stringifyObjects is true', () => {
    assert.strictEqual(escape(value, { stringifyObjects: true }), expected);
  });

  it('should stringify object when stringifyObjects is false', () => {
    assert.strictEqual(escape(value, { stringifyObjects: false }), expected);
  });

  it('should throw instead of stringifying object when stringifyObjects is 0', () => {
    // @ts-expect-error: testing 0 as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: 0 };

    assert.throws(
      () => escape(value, options),
      notBoolean('stringifyObjects', 'number')
    );
  });

  it('should throw instead of stringifying object when stringifyObjects is empty string', () => {
    // @ts-expect-error: testing empty string as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: '' };

    assert.throws(
      () => escape(value, options),
      notBoolean('stringifyObjects', 'string')
    );
  });

  it('should stringify a Map when stringifyObjects is true', () => {
    assert.strictEqual(
      escape(new Map([['password', 1]]), { stringifyObjects: true }),
      "'[object Map]'"
    );
  });
});

describe('Object expansion when stringifyObjects is nullish', () => {
  const value = { password: 1 };
  const expanded = '`password` = 1';

  it('should expand object when stringifyObjects is undefined', () => {
    assert.strictEqual(
      escape(value, { stringifyObjects: undefined }),
      expanded
    );
  });

  it('should throw instead of expanding object when stringifyObjects is null', () => {
    // @ts-expect-error: testing null as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: null };

    assert.throws(
      () => escape(value, options),
      notBoolean('stringifyObjects', 'null')
    );
  });

  it('should expand object when stringifyObjects is omitted', () => {
    assert.strictEqual(escape(value), expanded);
  });
});

describe('Safe object to key-value expansion for SET clauses', () => {
  it('should expand single key-value pair', () => {
    assert.strictEqual(escape({ name: 'foo' }), "`name` = 'foo'");
  });

  it('should expand multiple key-value pairs', () => {
    assert.strictEqual(
      escape({ name: 'foo', email: 'bar@test.com' }),
      "`name` = 'foo', `email` = 'bar@test.com'"
    );
  });

  it('should expand mixed value types', () => {
    assert.strictEqual(
      escape({ name: 'foo', active: true, age: 30 }),
      "`name` = 'foo', `active` = true, `age` = 30"
    );
  });

  it('should skip function values', () => {
    assert.strictEqual(escape({ name: 'foo', fn: () => {} }), "`name` = 'foo'");
  });

  it('should skip function values inside a Map', () => {
    const value = new Map<string, string | (() => void)>([
      ['name', 'foo'],
      ['fn', () => {}],
    ]);

    // @ts-expect-error: testing a function value inside a Map at runtime
    assert.strictEqual(escape(value), "`name` = 'foo'");
  });

  it('should skip inherited properties', () => {
    const value = { own: 1 };

    Object.setPrototypeOf(value, { inherited: 2 });

    assert.strictEqual(escape(value), '`own` = 1');
  });
});

describe('An object with no column to set is refused unless stringifyObjects is set', () => {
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
    it(`should refuse ${name} when stringifyObjects is nullish`, () => {
      assert.throws(() => escape(value), noColumnToSet);
    });

    it(`should stringify ${name} when stringifyObjects is set`, () => {
      assert.strictEqual(
        escape(value, { stringifyObjects: true }),
        stringified
      );
    });
  }
});

describe('An object with no string form throws a TypeError that says so, wherever its text is written', () => {
  const ownError = new RangeError("the object's own conversion failed");
  const positions: {
    name: string;
    write: (value: Record<string, unknown>) => string;
  }[] = [
    {
      name: 'stringified',
      write: (value) => escape(value, { stringifyObjects: true }),
    },
    {
      name: 'in an array',
      write: (value) => escape([1, value], { stringifyObjects: true }),
    },
    {
      name: 'in a nested array',
      write: (value) => escape([[1, value]], { stringifyObjects: true }),
    },
    {
      name: 'in a Set',
      write: (value) => escape(new Set([1, value]), { stringifyObjects: true }),
    },
    {
      name: 'as the value of an expanded object',
      write: (value) => escape({ a: value }),
    },
    {
      name: 'as the value of an expanded Map',
      write: (value) => escape(new Map([['a', value]])),
    },
    {
      name: 'as the value of an expand mark',
      write: (value) =>
        escape(expand({ a: value }), { stringifyObjects: true }),
    },
    { name: 'given to arrayToList', write: (value) => arrayToList([value]) },
    {
      name: 'as the value given to objectToValues',
      write: (value) => objectToValues({ a: value }),
    },
  ];
  const written = [
    {
      name: 'an object without a prototype that has its own valueOf',
      write: () =>
        escape(withoutPrototype({ valueOf: () => 7 }), {
          stringifyObjects: true,
        }),
      expected: "'7'",
    },
    {
      name: 'an object without a prototype that has its own Symbol.toPrimitive',
      write: () =>
        escape(withoutPrototype({ [Symbol.toPrimitive]: () => 'prim' }), {
          stringifyObjects: true,
        }),
      expected: "'prim'",
    },
    {
      name: 'an object without a prototype expanded into its keys',
      write: () => escape(withoutPrototype({ id: 1 })),
      expected: '`id` = 1',
    },
    {
      name: 'a JSON object whose toString is not a function expanded into its keys',
      write: () => escape(JSON.parse('{"toString":"x","a":1}')),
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
        () => escape(value, { stringifyObjects: true }),
        (error) => error === ownError
      );
    });
});
