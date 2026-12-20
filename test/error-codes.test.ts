import type { ErrorCode } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import {
  createOptions,
  escape,
  escapeId,
  expand,
  raw,
  toPositional,
} from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { callWith } from './__utils__/callWith.ts';
import { format } from './__utils__/format.ts';
import { nonFiniteNumber } from './__utils__/nonFiniteNumber.ts';
import { sqlNotString } from './__utils__/sqlNotString.ts';
import { thrownBy } from './__utils__/thrownBy.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';

type CodedCall = { name: string; call: () => unknown };

type PrototypeProperty = {
  name: string;
  prototype: object;
  key: string;
  descriptor: PropertyDescriptor;
};

const noBackslashEscapes = { sqlMode: { noBackslashEscapes: true } };
const sqlStrings = { unsafe: { toSqlString: true } };

const invalidArguments: CodedCall[] = [
  {
    name: 'a value given to expand that is not an object or a Map',
    call: callWith(expand, 'id = 1', { columns: ['id'] }),
  },
  {
    name: 'a value given to expand that passes for a Map without being one',
    call: callWith(expand, Object.create(Map.prototype), { columns: ['id'] }),
  },
  { name: 'a number given to raw', call: callWith(raw, 42) },
  {
    name: 'a number given to toPositional as the query',
    call: callWith(toPositional, 42),
  },
  {
    name: 'a query with a placeholder given to toPositional without values',
    call: callWith(toPositional, 'SELECT :id'),
  },
  {
    name: 'a number given to format as the query, with no value to write',
    call: callWith(format, 42),
  },
  {
    name: 'a number given to format as the query, with a value to write',
    call: callWith(format, 42, ['a']),
  },
  {
    name: 'a single value given to format outside an array',
    call: callWith(format, 'SELECT ?', 42),
  },
  {
    name: 'a string where the options of escape go',
    call: callWith(escape, 'a', 'Z'),
  },
  {
    name: 'a boolean where the options of format go, with no value to write',
    call: callWith(format, 'SELECT 1', [], true),
  },
  {
    name: 'a string given to createOptions',
    call: callWith(createOptions, 'Z'),
  },
  {
    name: 'an array where the options of expand go',
    call: callWith(expand, { id: 1 }, ['id']),
  },
  {
    name: 'an unknown option',
    call: callWith(escape, 'a', { timezon: 'Z' }),
  },
  {
    name: 'an unknown SQL mode',
    call: callWith(escape, 'a', { sqlMode: { noBackslashEscape: true } }),
  },
  {
    name: 'an unknown unsafe use',
    call: callWith(escapeId, 'a', { unsafe: { toSqlString: true } }),
  },
  {
    name: 'a SQL mode that is not a boolean',
    call: callWith(escape, 'a', { sqlMode: { ansiQuotes: 1 } }),
  },
  {
    name: 'a SQL mode option that is not an object',
    call: callWith(escape, 'a', { sqlMode: true }),
  },
  {
    name: 'a timezone that is not a string',
    call: callWith(escape, 'a', { timezone: 0 }),
  },
  {
    name: 'a timezone that is not one',
    call: callWith(escape, 'a', { timezone: 'UTC' }),
  },
  {
    name: 'an argument given to escape after its options',
    call: callWith(escape, 'a', undefined, 'Z'),
  },
  {
    name: 'an argument given to format after its options',
    call: callWith(format, 'SELECT ?', ['a'], undefined, undefined, {}),
  },
  {
    name: 'columns that are not an array of strings',
    call: callWith(expand, { id: 1 }, { columns: 'id' }),
  },
  {
    name: 'options of expand that name no column',
    call: callWith(expand, { id: 1 }, {}),
  },
  {
    name: 'options of expand that hold both columns and allColumns',
    call: callWith(
      expand,
      { id: 1 },
      { columns: ['id'], unsafe: { allColumns: true } }
    ),
  },
];

const invalidValues: CodedCall[] = [
  {
    name: 'an identifier with no name of its own',
    call: callWith(escapeId, undefined),
  },
  {
    name: 'an identifier that is an object with no text',
    call: callWith(escapeId, withoutPrototype({})),
  },
  {
    name: 'a value that is an object with no text',
    call: callWith(escape, withoutPrototype({})),
  },
  {
    name: 'a list of two values as the value of a column',
    call: () => escape(expand({ tags: ['a', 'b'] }, { columns: ['tags'] })),
  },
  {
    name: 'a list of two values bound to column = ? in a SET clause',
    call: () => format('UPDATE t SET a = ?', [['a', 'b']]),
  },
  {
    name: 'an expanded object with no column to set',
    call: () => escape(expand({}, { columns: [] })),
  },
  {
    name: 'a date where a SET clause expects key = value pairs',
    call: () => format('UPDATE t SET ?', [new Date(0)]),
  },
  {
    name: 'an unmarked object where a SET clause expects key = value pairs',
    call: () => format('UPDATE t SET ?', [{ id: 1 }]),
  },
  { name: 'the number NaN', call: () => escape(Number.NaN) },
  {
    name: 'a value that passes for a Date without being one',
    call: () => escape({ [Symbol.toStringTag]: 'Date' }),
  },
  {
    name: 'a value that passes for a Set without being one',
    call: () => escape(Object.create(Set.prototype)),
  },
  {
    name: 'a value that passes for a Map without being one',
    call: () =>
      escape(Object.create(Map.prototype), { unsafe: { expandObjects: true } }),
  },
  {
    name: 'a toSqlString method that returns undefined',
    call: () => escape({ toSqlString: () => undefined }, sqlStrings),
  },
  {
    name: 'a toSqlString method that returns an object with no text',
    call: () => escape({ toSqlString: () => withoutPrototype({}) }, sqlStrings),
  },
];

const ambiguousSql: CodedCall[] = [
  {
    name: 'a quote after an odd number of backslashes in format',
    call: () =>
      format("SELECT 'C:\\' AS dir, ? AS name", ["it's"], noBackslashEscapes),
  },
  {
    name: 'a quote after an odd number of backslashes in toPositional',
    call: () =>
      toPositional(
        "SELECT 'C:\\' AS dir, :name AS name",
        { name: "it's" },
        noBackslashEscapes
      ),
  },
  {
    name: 'an empty value that joins / and * into a comment opener',
    call: () => format('SELECT a/?*2', [[]]),
  },
  {
    name: 'a value that writes */ inside an executable comment',
    call: () => format('SELECT 1 /*!99999 , ? */', ['*/']),
  },
  {
    name: 'a placeholder in the version of an executable comment',
    call: () =>
      format('SELECT * FROM users WHERE id > 0 /*!!? AND id = 1 */', [99999]),
  },
  {
    name: 'a */ in a string inside an executable comment',
    call: () => format("SELECT 1 /*!99999 '*/', ? */", ['x']),
  },
  {
    name: 'a */ in a string inside an executable comment, before a name in toPositional',
    call: () => toPositional("SELECT /*!40101 '*/' */ :id", { id: 1 }),
  },
  {
    name: 'a */ in dollar-quoted text inside an optimizer hint, before a name in toPositional',
    call: () => toPositional('SELECT /*+ $$ */ 1 , :id', { id: 1 }),
  },
  {
    name: 'a placeholder inside an optimizer hint where a ? left as written may take its value, in toPositional',
    call: () => toPositional('SELECT 1 /*+ , :a */ $a$ , ? , 2 $a$', { a: 1 }),
  },
  {
    name: 'a */* that ends an optimizer hint',
    call: () => format('SELECT /*+ BKA(t) */* FROM t WHERE id = ?', [7]),
  },
  {
    name: 'a /*/ that ends an optimizer hint',
    call: () => format('SELECT /*+ a /*/ ? */ 1', ['x']),
  },
  {
    name: 'a */ that servers read as the end of different comments',
    call: () => format('SELECT /*! /*!!50000 1 */ 2 */, ?', ['x']),
  },
  {
    name: 'a placeholder inside dollar-quoted text',
    call: () => format('SELECT $$ ? $$', [1]),
  },
  {
    name: 'a placeholder after dollar-quoted text that holds a quote',
    call: () => format("SELECT $$ 'a' $$, ?", [1]),
  },
  {
    name: 'a placeholder after a $ that follows a digit',
    call: () => format('SELECT c1$t$ FROM t WHERE id = ?', [1]),
  },
  {
    name: 'a placeholder next to a $',
    call: () => format('SELECT price$? FROM t', [1]),
  },
];

const codes: { code: ErrorCode; calls: CodedCall[] }[] = [
  { code: 'ERR_SQL_ESCAPER_INVALID_ARGUMENT', calls: invalidArguments },
  { code: 'ERR_SQL_ESCAPER_INVALID_VALUE', calls: invalidValues },
  { code: 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL', calls: ambiguousSql },
];

const oneOfEachCode: {
  call: () => unknown;
  message: string;
  code: ErrorCode;
}[] = [
  {
    call: callWith(raw, 42),
    message: sqlNotString.message,
    code: 'ERR_SQL_ESCAPER_INVALID_ARGUMENT',
  },
  {
    call: () => escape(Number.NaN),
    message: nonFiniteNumber('NaN').message,
    code: 'ERR_SQL_ESCAPER_INVALID_VALUE',
  },
  {
    call: () =>
      format("SELECT 'C:\\' AS dir, ? AS name", ["it's"], noBackslashEscapes),
    message: ambiguousQuoteAt(11).message,
    code: 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL',
  },
];

const messagesAndCodeProperties = oneOfEachCode.map(({ message, code }) => ({
  message,
  code: { value: code, enumerable: true, writable: true, configurable: true },
}));

// Two calls of each code, each rejected by a different check
const twoChecksOfEachCode: { call: () => unknown; code: ErrorCode }[] = [
  { call: callWith(raw, 42), code: 'ERR_SQL_ESCAPER_INVALID_ARGUMENT' },
  {
    call: callWith(toPositional, 42),
    code: 'ERR_SQL_ESCAPER_INVALID_ARGUMENT',
  },
  { call: () => escape(Number.NaN), code: 'ERR_SQL_ESCAPER_INVALID_VALUE' },
  {
    call: callWith(escapeId, undefined),
    code: 'ERR_SQL_ESCAPER_INVALID_VALUE',
  },
  {
    call: () =>
      format("SELECT 'C:\\' AS dir, ? AS name", ["it's"], noBackslashEscapes),
    code: 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL',
  },
  {
    call: () => format('SELECT a/?*2', [[]]),
    code: 'ERR_SQL_ESCAPER_AMBIGUOUS_SQL',
  },
];

// What a call of each code throws while the prototypes hold the properties, which are removed right after
const thrownWhile = (properties: PrototypeProperty[]): unknown[] => {
  try {
    for (const { prototype, key, descriptor } of properties)
      Object.defineProperty(prototype, key, {
        ...descriptor,
        configurable: true,
      });

    return oneOfEachCode.map(({ call }) => thrownBy(call));
  } finally {
    for (const { prototype, key } of properties)
      Reflect.deleteProperty(prototype, key);
  }
};

const messageAndCodePropertyOf = (thrown: unknown): unknown =>
  thrown instanceof TypeError
    ? {
        message: thrown.message,
        code: Object.getOwnPropertyDescriptor(thrown, 'code'),
      }
    : thrown;

const codeOf = (thrown: unknown): unknown =>
  thrown instanceof TypeError && 'code' in thrown ? thrown.code : undefined;

// The first line of a stack that ends in a position is its first frame on Node.js, Bun, and Deno
const firstFrameOf = (thrown: unknown): string | undefined =>
  thrown instanceof Error
    ? thrown.stack?.split('\n').find((line) => /:\d+:\d+\)?$/.test(line))
    : undefined;

describe('Error codes: every error the package throws is a TypeError that says who has to fix what', () => {
  const inheritedCodes: PrototypeProperty[] = [
    {
      name: 'an accessor named code on Error.prototype',
      prototype: Error.prototype,
      key: 'code',
      descriptor: { get: () => 'ERR_INHERITED', set: () => {} },
    },
    {
      name: 'a read-only code on Error.prototype',
      prototype: Error.prototype,
      key: 'code',
      descriptor: { value: 'ERR_INHERITED', writable: false },
    },
    {
      name: 'a code on Object.prototype',
      prototype: Object.prototype,
      key: 'code',
      descriptor: { value: 'ERR_INHERITED', writable: true, enumerable: true },
    },
  ];
  const inheritedDescriptorFields: PrototypeProperty[] = [
    {
      name: 'a string named get on Object.prototype',
      prototype: Object.prototype,
      key: 'get',
      descriptor: { value: 'x' },
    },
    {
      name: 'a function named get on Object.prototype',
      prototype: Object.prototype,
      key: 'get',
      descriptor: { value: () => 'x' },
    },
    {
      name: 'a string named set on Object.prototype',
      prototype: Object.prototype,
      key: 'set',
      descriptor: { value: 'x' },
    },
    {
      name: 'a function named set on Object.prototype',
      prototype: Object.prototype,
      key: 'set',
      descriptor: { value: () => {} },
    },
  ];
  const prototypeProperties: PrototypeProperty[][] = [
    ...inheritedCodes.map((code) => [code]),
    ...inheritedDescriptorFields.map((field) => [field]),
    ...inheritedCodes.flatMap((code) =>
      inheritedDescriptorFields.map((field) => [code, field])
    ),
  ];

  for (const { code, calls } of codes)
    for (const { name, call } of calls)
      it(`should throw ${code} for ${name}`, () => {
        assert.throws(call, { name: 'TypeError', code });
      });

  it('should give each error its message, and its code as an own enumerable, writable, and configurable property', () => {
    const thrown = oneOfEachCode.map(({ call }) => thrownBy(call));

    assert.deepStrictEqual(
      thrown.map(messageAndCodePropertyOf),
      messagesAndCodeProperties
    );
  });

  for (const properties of prototypeProperties)
    it(`should keep the message of each error, and its code as an own enumerable, writable, and configurable property, with ${properties.map(({ name }) => name).join(' and ')}`, () => {
      const thrown = thrownWhile(properties);

      assert.deepStrictEqual(
        thrown.map(messageAndCodePropertyOf),
        messagesAndCodeProperties
      );
    });

  it('should start the stack of each error at the check that rejected, with no frame added for its code', () => {
    const thrown = twoChecksOfEachCode.map(({ call }) => thrownBy(call));
    const firstFrames = thrown.map(firstFrameOf);

    assert.deepStrictEqual(
      thrown.map(codeOf),
      twoChecksOfEachCode.map(({ code }) => code)
    );
    assert.strictEqual(firstFrames.includes(undefined), false);
    assert.strictEqual(new Set(firstFrames).size, firstFrames.length);
  });

  it("should give its own error a code, and pass on an error thrown by the caller's own code as it is, with none", () => {
    const ownError = new TypeError('thrown by toString');
    const throwing = {
      toString: (): string => {
        throw ownError;
      },
    };

    assert.throws(() => escape(withoutPrototype({})), {
      name: 'TypeError',
      code: 'ERR_SQL_ESCAPER_INVALID_VALUE',
    });
    assert.throws(
      () => escape(throwing),
      (error) => error === ownError
    );
    assert.strictEqual('code' in ownError, false);
  });
});
