import { Buffer } from 'node:buffer';
import vm from 'node:vm';
import { assert, describe, it } from 'poku';
import { escape, escapeId, expand, format, raw } from '../src/index.ts';
import { noNameToQuote } from './__utils__/noNameToQuote.ts';
import { noOwnName } from './__utils__/noOwnName.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

describe('Identifiers: a name is quoted so it can never break out', () => {
  const identifiers = [
    { name: 'a plain name', value: 'users', expected: '`users`' },
    { name: 'a name with a backtick', value: 'us`ers', expected: '`us``ers`' },
    {
      name: 'a qualified name',
      value: 'app.users',
      expected: '`app`.`users`',
    },
    {
      name: 'a qualified name with backticks',
      value: 'a`pp.us`ers',
      expected: '`a``pp`.`us``ers`',
    },
    {
      name: 'a JSON path',
      value: "data->'$.a'",
      expected: "`data->'$.a'`",
    },
    {
      name: 'a JSON operator without a dot',
      value: 'data->a',
      expected: '`data->a`',
    },
    {
      name: 'a JSON path with a backtick',
      value: "da`ta->'$.a'",
      expected: "`da``ta->'$.a'`",
    },
    {
      name: 'a JSON operator with a backtick and no dot',
      value: 'da`ta->a',
      expected: '`da``ta->a`',
    },
    {
      name: 'a dash and a greater-than sign that do not form an operator',
      value: 'a-.b>c',
      expected: '`a-`.`b>c`',
    },
    {
      name: 'a name that tries to close its quoting',
      value: 'users` WHERE 1=1 -- ',
      expected: '`users`` WHERE 1=1 -- `',
    },
    {
      name: 'a qualified name that tries to close its quoting',
      value: 'a`.`b',
      expected: '`a```.```b`',
    },
    {
      name: 'a JSON path that tries to close its quoting',
      value: 'a`->`b',
      expected: '`a``->``b`',
    },
  ];

  for (const { name, value, expected } of identifiers)
    it(`should quote ${name}`, () => {
      assert.strictEqual(escapeId(value), expected);
    });

  it('should double a backtick inside an identifier', () => {
    assert.strictEqual(escapeId('a`b'), '`a``b`');
  });

  it('should quote a dotted name per segment', () => {
    assert.strictEqual(escapeId('a.b'), '`a`.`b`');
  });
});

describe('Identifiers: a whole name stays one identifier when qualification is forbidden', () => {
  const identifiers = [
    { name: 'a plain name', value: 'users', expected: '`users`' },
    { name: 'a name with a backtick', value: 'us`ers', expected: '`us``ers`' },
    { name: 'a dotted name', value: 'app.users', expected: '`app.users`' },
    {
      name: 'a dotted name with a backtick',
      value: 'a`pp.users',
      expected: '`a``pp.users`',
    },
    {
      name: 'a JSON path with a backtick',
      value: "da`ta->'$.a'",
      expected: "`da``ta->'$.a'`",
    },
  ];

  for (const { name, value, expected } of identifiers)
    it(`should keep ${name} whole`, () => {
      assert.strictEqual(escapeId(value, true), expected);
    });
});

describe('Identifiers: placeholders and object keys follow the same quoting', () => {
  it('should quote a JSON path with a backtick bound to an identifier placeholder', () => {
    assert.strictEqual(
      format('SELECT ?? FROM t', ["da`ta->'$.a'"]),
      "SELECT `da``ta->'$.a'` FROM t"
    );
  });

  it('should quote a JSON path with a backtick used as a SET key', () => {
    assert.strictEqual(
      format('UPDATE t SET ?', [{ "da`ta->'$.a'": 1 }]),
      "UPDATE t SET `da``ta->'$.a'` = 1"
    );
  });

  it('should double the backtick of an expanded object key inside SET', () => {
    assert.strictEqual(
      format('UPDATE t SET ?', [{ 'a`b': 1 }], false),
      'UPDATE t SET `a``b` = 1'
    );
  });

  it('should quote a ?? identifier taken from input', () => {
    assert.strictEqual(
      format('SELECT ?? FROM t', ['a`b'], false),
      'SELECT `a``b` FROM t'
    );
  });
});

describe('Identifiers: an object with no string form throws a TypeError that says so', () => {
  const ownError = new RangeError("the object's own conversion failed");
  const withValueOf = withoutPrototype({ valueOf: () => 7 });
  const positions: {
    name: string;
    write: (value: Record<string, unknown>) => string;
  }[] = [
    { name: 'given to escapeId', write: (value) => escapeId(value) },
    {
      name: 'in a list given to escapeId',
      write: (value) => escapeId(['a', value]),
    },
    {
      name: 'bound to an identifier placeholder',
      write: (value) => format('SELECT ?? FROM t', [value]),
    },
    {
      name: 'as the key of a Map expanded in SET',
      // @ts-expect-error: testing an object key of a Map at runtime
      write: (value) => format('UPDATE t SET ?', [new Map([[value, 1]])]),
    },
    {
      name: 'as the key of a Map given to escape',
      // @ts-expect-error: testing an object key of a Map at runtime
      write: (value) => escape(new Map([[value, 1]])),
    },
  ];
  const identifiers = [
    {
      name: 'an object without a prototype that has its own valueOf',
      write: () => escapeId(withValueOf),
      expected: '`7`',
    },
    {
      name: 'an object without a prototype that has its own Symbol.toPrimitive',
      write: () =>
        escapeId(withoutPrototype({ [Symbol.toPrimitive]: () => 'prim' })),
      expected: '`prim`',
    },
    {
      name: 'a Map key without a prototype that has its own valueOf',
      // @ts-expect-error: testing an object key of a Map at runtime
      write: () => format('UPDATE t SET ?', [new Map([[withValueOf, 1]])]),
      expected: 'UPDATE t SET `7` = 1',
    },
  ];
  const throwingToString = {
    toString: (): string => {
      throw ownError;
    },
  };
  const ownErrorPositions = [
    {
      name: 'an object given to escapeId',
      write: () => escapeId(throwingToString),
    },
    {
      name: 'a Map key expanded in SET',
      write: () =>
        // @ts-expect-error: testing an object key of a Map at runtime
        format('UPDATE t SET ?', [new Map([[throwingToString, 1]])]),
    },
  ];

  for (const { name: position, write } of positions)
    for (const { name, value } of withoutStringForm)
      it(`should throw for ${name} ${position}`, () => {
        assert.throws(() => write(value), noNameToQuote);
      });

  for (const { name, write, expected } of identifiers)
    it(`should still quote ${name}`, () => {
      const actual = write();

      assert.strictEqual(actual, expected);
    });

  for (const { name, write } of ownErrorPositions)
    it(`should pass on the error thrown by the toString of ${name} unchanged`, () => {
      assert.throws(write, (error) => error === ownError);
    });
});

describe('Identifiers: a value with no name of its own throws a TypeError that says so', () => {
  class Users {}

  const positions: { name: string; write: (value: unknown) => string }[] = [
    // @ts-expect-error: testing values outside SqlValue at runtime
    { name: 'given to escapeId', write: (value) => escapeId(value) },
    {
      name: 'in a list given to escapeId',
      // @ts-expect-error: testing values outside SqlValue at runtime
      write: (value) => escapeId(['a', value]),
    },
    {
      name: 'bound to an identifier placeholder',
      // @ts-expect-error: testing values outside SqlValue at runtime
      write: (value) => format('SELECT ?? FROM t', [value]),
    },
    {
      name: 'as the key of a Map expanded in SET',
      // @ts-expect-error: testing a key of a Map that is not a string at runtime
      write: (value) => format('UPDATE t SET ?', [new Map([[value, 1]])]),
    },
    {
      name: 'as the key of a Map given to escape',
      // @ts-expect-error: testing a key of a Map that is not a string at runtime
      write: (value) => escape(new Map([[value, 1]])),
    },
  ];
  const withoutOwnName: { name: string; value: unknown }[] = [
    { name: 'undefined', value: undefined },
    { name: 'null', value: null },
    { name: 'a Symbol', value: Symbol('a') },
    { name: 'a plain object', value: {} },
    {
      name: 'a plain object from another realm',
      value: vm.runInNewContext('({})'),
    },
    {
      name: 'an object with only its own valueOf',
      value: { valueOf: () => 7 },
    },
    { name: 'an instance of a class without toString', value: new Users() },
    { name: 'a mark of expand()', value: expand({ id: 1 }) },
    { name: 'raw SQL', value: raw('COUNT(*)') },
    { name: 'a Map', value: new Map([['id', 1]]) },
    { name: 'a Set', value: new Set(['id']) },
    { name: 'a Promise', value: Promise.resolve('users') },
    { name: 'a function', value: () => 'users' },
    { name: 'a class', value: Users },
  ];
  const withOwnName: { name: string; value: unknown; expected: string }[] = [
    { name: 'a number', value: 42, expected: '`42`' },
    { name: 'a boolean', value: true, expected: '`true`' },
    { name: 'a bigint', value: 10n, expected: '`10`' },
    { name: 'a Buffer', value: Buffer.from('users'), expected: '`users`' },
    {
      name: 'an object with its own toString',
      value: { toString: () => 'users' },
      expected: '`users`',
    },
    {
      name: 'an object with its own Symbol.toPrimitive',
      value: { [Symbol.toPrimitive]: () => 'users' },
      expected: '`users`',
    },
    {
      name: 'a function with its own toString',
      value: Object.assign(() => 'ignored', { toString: () => 'users' }),
      expected: '`users`',
    },
  ];
  const qualifiedName = { toString: () => 'app.users' };

  for (const { name: position, write } of positions)
    for (const { name, value } of withoutOwnName)
      it(`should throw for ${name} ${position}`, () => {
        assert.throws(() => write(value), noOwnName);
      });

  for (const { name, value, expected } of withOwnName)
    it(`should still quote ${name} wherever an identifier is written`, () => {
      // @ts-expect-error: testing values outside SqlValue at runtime
      const quoted = escapeId(value);
      // @ts-expect-error: testing values outside SqlValue at runtime
      const listed = escapeId(['id', value]);
      // @ts-expect-error: testing values outside SqlValue at runtime
      const bound = format('SELECT ?? FROM t', [value]);
      // @ts-expect-error: testing a key of a Map that is not a string at runtime
      const key = format('UPDATE t SET ?', [new Map([[value, 1]])]);

      assert.strictEqual(quoted, expected);
      assert.strictEqual(listed, `\`id\`, ${expected}`);
      assert.strictEqual(bound, `SELECT ${expected} FROM t`);
      assert.strictEqual(key, `UPDATE t SET ${expected} = 1`);
    });

  it('should still split a qualified name taken from an object with its own toString', () => {
    assert.strictEqual(escapeId(qualifiedName), '`app`.`users`');
  });

  it('should keep a dotted name taken from an object with its own toString whole when qualification is forbidden', () => {
    assert.strictEqual(escapeId(qualifiedName, true), '`app.users`');
  });
});
