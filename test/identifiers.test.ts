import type {
  EscapeIdOptions,
  EscapeOptions,
  UnsafeUses,
} from '../src/index.ts';
import { Buffer } from 'node:buffer';
import vm from 'node:vm';
import { assert, describe, it } from 'poku';
import {
  createOptions,
  escape,
  escapeId,
  expand,
  format,
  objectToValues,
  raw,
} from '../src/index.ts';
import { noOwnName } from './__utils__/noOwnName.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';
import { withoutStringForm } from './__utils__/withoutStringForm.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };
const qualifiedNames: EscapeIdOptions = { unsafe: { qualifiedNames: true } };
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
    write: (value) =>
      // @ts-expect-error: testing a key of a Map that is not a string at runtime
      format('UPDATE t SET ?', [new Map([[value, 1]])], expandObjects),
  },
  {
    name: 'as the key of a Map given to escape',
    // @ts-expect-error: testing a key of a Map that is not a string at runtime
    write: (value) => escape(new Map([[value, 1]]), expandObjects),
  },
];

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
      assert.strictEqual(escapeId(value, qualifiedNames), expected);
    });

  it('should double a backtick inside an identifier', () => {
    assert.strictEqual(escapeId('a`b'), '`a``b`');
  });

  it('should quote a dotted name per segment', () => {
    assert.strictEqual(escapeId('a.b', qualifiedNames), '`a`.`b`');
  });
});

describe('Identifiers: a whole name stays one identifier unless qualifiedNames is set', () => {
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
    {
      name: 'a dotted name with backticks on each side of the dot',
      value: 'a`pp.us`ers',
      expected: '`a``pp.us``ers`',
    },
    {
      name: 'a dash and a greater-than sign around a dot',
      value: 'a-.b>c',
      expected: '`a-.b>c`',
    },
    {
      name: 'a dotted name that tries to close its quoting',
      value: 'a`.`b',
      expected: '`a``.``b`',
    },
    {
      name: 'a name made of dots',
      value: '..',
      expected: '`..`',
    },
  ];

  for (const { name, value, expected } of identifiers)
    it(`should keep ${name} whole`, () => {
      const quoted = escapeId(value);
      const listed = escapeId(['id', value]);
      const bound = format('SELECT ?? FROM t', [value]);
      const qualifiedLeftOut = escapeId(value, { unsafe: {} });
      const qualifiedOff = escapeId(value, {
        unsafe: { qualifiedNames: false },
      });

      assert.strictEqual(quoted, expected);
      assert.strictEqual(listed, `\`id\`, ${expected}`);
      assert.strictEqual(bound, `SELECT ${expected} FROM t`);
      assert.strictEqual(qualifiedLeftOut, expected);
      assert.strictEqual(qualifiedOff, expected);
    });

  it('should split a name bound to ?? into qualified parts only with qualifiedNames', () => {
    const whole = format('SELECT ?? FROM t', ['t.a']);
    const qualified = format('SELECT ?? FROM t', ['t.a'], qualifiedNames);
    const list = format('SELECT ?? FROM t', [['t.a', 'b']], qualifiedNames);
    const placeholders = format('SELECT ??.?? FROM t', ['t', 'a']);

    assert.strictEqual(whole, 'SELECT `t.a` FROM t');
    assert.strictEqual(qualified, 'SELECT `t`.`a` FROM t');
    assert.strictEqual(list, 'SELECT `t`.`a`, `b` FROM t');
    assert.strictEqual(placeholders, 'SELECT `t`.`a` FROM t');
  });
});

describe('Identifiers: each key of an expanded object stays one column name unless qualifiedNames is set', () => {
  const marked = expand({ 't.a': 1 }, { columns: ['t.a'] });
  const markedMap = expand(new Map([['t.a', 1]]), { columns: ['t.a'] });
  const writers: {
    name: string;
    uses: UnsafeUses;
    write: (options: EscapeOptions) => string;
    statement: (pair: string) => string;
  }[] = [
    {
      name: 'a marked object in a SET clause',
      uses: {},
      write: (options) => format('UPDATE t SET ?', [marked], options),
      statement: (pair) => `UPDATE t SET ${pair}`,
    },
    {
      name: 'a marked Map in an ON DUPLICATE KEY UPDATE clause',
      uses: {},
      write: (options) =>
        format(
          'INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ?',
          [markedMap],
          options
        ),
      statement: (pair) =>
        `INSERT INTO t (id) VALUES (1) ON DUPLICATE KEY UPDATE ${pair}`,
    },
    {
      name: 'a marked object in a WHERE clause',
      uses: {},
      write: (options) => format('SELECT * FROM t WHERE ?', [marked], options),
      statement: (pair) => `SELECT * FROM t WHERE ${pair}`,
    },
    {
      name: 'an unmarked object in a SET clause with expandObjects',
      uses: { expandObjects: true },
      write: (options) => format('UPDATE t SET ?', [{ 't.a': 1 }], options),
      statement: (pair) => `UPDATE t SET ${pair}`,
    },
    {
      name: 'an unmarked Map in a SET clause with expandObjects',
      uses: { expandObjects: true },
      write: (options) =>
        format('UPDATE t SET ?', [new Map([['t.a', 1]])], options),
      statement: (pair) => `UPDATE t SET ${pair}`,
    },
    {
      name: 'a marked object given to escape',
      uses: {},
      write: (options) => escape(marked, options),
      statement: (pair) => pair,
    },
    {
      name: 'a marked Map given to escape',
      uses: {},
      write: (options) => escape(markedMap, options),
      statement: (pair) => pair,
    },
    {
      name: 'an unmarked object given to escape with expandObjects',
      uses: { expandObjects: true },
      write: (options) => escape({ 't.a': 1 }, options),
      statement: (pair) => pair,
    },
    {
      name: 'an unmarked Map given to escape with expandObjects',
      uses: { expandObjects: true },
      write: (options) => escape(new Map([['t.a', 1]]), options),
      statement: (pair) => pair,
    },
  ];

  for (const { name, uses, write, statement } of writers) {
    it(`should keep whole the dotted key of ${name}`, () => {
      const leftOut = write({ unsafe: uses });
      const turnedOff = write({ unsafe: { ...uses, qualifiedNames: false } });

      assert.strictEqual(leftOut, statement('`t.a` = 1'));
      assert.strictEqual(turnedOff, statement('`t.a` = 1'));
    });

    it(`should split the dotted key of ${name} when qualifiedNames is set, plain or prepared`, () => {
      const options: EscapeOptions = {
        unsafe: { ...uses, qualifiedNames: true },
      };
      const plain = write(options);
      const prepared = write(createOptions(options));

      assert.strictEqual(plain, statement('`t`.`a` = 1'));
      assert.strictEqual(prepared, statement('`t`.`a` = 1'));
    });
  }

  it('should keep the dotted keys of a mark and of objectToValues whole with no options', () => {
    const formatted = format('UPDATE t SET ?', [marked]);
    const escaped = escape(markedMap);
    const assigned = objectToValues({ 't.a': 1, 'a`.`b': 2 });
    const assignedMap = objectToValues(new Map([['t.a', 1]]));

    assert.strictEqual(formatted, 'UPDATE t SET `t.a` = 1');
    assert.strictEqual(escaped, '`t.a` = 1');
    assert.strictEqual(assigned, '`t.a` = 1, `a``.``b` = 2');
    assert.strictEqual(assignedMap, '`t.a` = 1');
  });

  it('should write values the same with qualifiedNames, which only splits names', () => {
    const escaped = escape(['t.a', 't.b'], qualifiedNames);
    const formatted = format('SELECT * FROM t WHERE a = ?', ['t.a'], {
      unsafe: { qualifiedNames: true },
    });

    assert.strictEqual(escaped, "'t.a', 't.b'");
    assert.strictEqual(formatted, "SELECT * FROM t WHERE a = 't.a'");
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
      format('UPDATE t SET ?', [{ "da`ta->'$.a'": 1 }], expandObjects),
      "UPDATE t SET `da``ta->'$.a'` = 1"
    );
  });

  it('should double the backtick of an expanded object key inside SET', () => {
    assert.strictEqual(
      format('UPDATE t SET ?', [{ 'a`b': 1 }], {
        unsafe: { expandObjects: true },
      }),
      'UPDATE t SET `a``b` = 1'
    );
  });

  it('should quote a ?? identifier taken from input', () => {
    assert.strictEqual(
      format('SELECT ?? FROM t', ['a`b'], { unsafe: { expandObjects: true } }),
      'SELECT `a``b` FROM t'
    );
  });
});

describe('Identifiers: an object with no string form throws a TypeError that says so', () => {
  const ownError = new RangeError("the object's own conversion failed");
  const withValueOf = withoutPrototype({ valueOf: () => 7 });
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
      write: () =>
        // @ts-expect-error: testing an object key of a Map at runtime
        format('UPDATE t SET ?', [new Map([[withValueOf, 1]])], expandObjects),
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
        format(
          'UPDATE t SET ?',
          // @ts-expect-error: testing an object key of a Map at runtime
          [new Map([[throwingToString, 1]])],
          expandObjects
        ),
    },
  ];

  for (const { name: position, write } of positions)
    for (const { name, value } of withoutStringForm)
      it(`should throw for ${name} ${position}`, () => {
        assert.throws(() => write(value), noOwnName);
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

  const withoutOwnName: { name: string; value: unknown }[] = [
    { name: 'undefined', value: undefined },
    { name: 'null', value: null },
    { name: 'the boolean true', value: true },
    { name: 'the boolean false', value: false },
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
    {
      name: 'a mark of expand()',
      value: expand({ id: 1 }, { unsafe: { allColumns: true } }),
    },
    { name: 'raw SQL', value: raw('COUNT(*)') },
    { name: 'a Map', value: new Map([['id', 1]]) },
    { name: 'a Set', value: new Set(['id']) },
    { name: 'a Promise', value: Promise.resolve('users') },
    { name: 'a function', value: () => 'users' },
    { name: 'a class', value: Users },
  ];
  const withOwnName: { name: string; value: unknown; expected: string }[] = [
    { name: 'a number', value: 42, expected: '`42`' },
    { name: 'the number zero', value: 0, expected: '`0`' },
    {
      name: 'the name true given as a string',
      value: 'true',
      expected: '`true`',
    },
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
      const key = format(
        'UPDATE t SET ?',
        // @ts-expect-error: testing a key of a Map that is not a string at runtime
        [new Map([[value, 1]])],
        expandObjects
      );

      assert.strictEqual(quoted, expected);
      assert.strictEqual(listed, `\`id\`, ${expected}`);
      assert.strictEqual(bound, `SELECT ${expected} FROM t`);
      assert.strictEqual(key, `UPDATE t SET ${expected} = 1`);
    });

  it('should still split a qualified name taken from an object with its own toString', () => {
    assert.strictEqual(
      escapeId(qualifiedName, qualifiedNames),
      '`app`.`users`'
    );
  });

  it('should keep a dotted name taken from an object with its own toString whole unless qualifiedNames is set', () => {
    assert.strictEqual(escapeId(qualifiedName), '`app.users`');
  });
});
