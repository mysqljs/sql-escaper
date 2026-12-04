import type { EscapeOptions } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { createOptions, format } from '../src/index.ts';
import { notBoolean } from './__utils__/notBoolean.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';

const expandObjects: EscapeOptions = { unsafe: { expandObjects: true } };
const preparedExpandObjects = createOptions(expandObjects);

describe('Safe SET with object parameter', () => {
  const sql = 'UPDATE users SET ?';
  const values = [{ name: 'foo', email: 'bar@test.com' }];
  const expected = "UPDATE users SET `name` = 'foo', `email` = 'bar@test.com'";

  it('should expand object to key-value pairs when expandObjects is true', () => {
    assert.strictEqual(format(sql, values, expandObjects), expected);
  });

  it('should throw instead of expanding object when expandObjects is null', () => {
    // @ts-expect-error: testing null as a non-boolean runtime value
    const options: EscapeOptions = { unsafe: { expandObjects: null } };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('unsafe.expandObjects', 'null')
    );
  });

  it('should expand object to key-value pairs when prepared options set expandObjects', () => {
    assert.strictEqual(format(sql, values, preparedExpandObjects), expected);
  });

  it('should throw instead of expanding object when expandObjects is 0', () => {
    // @ts-expect-error: testing 0 as a non-boolean runtime value
    const options: EscapeOptions = { unsafe: { expandObjects: 0 } };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('unsafe.expandObjects', 'number')
    );
  });

  it('should throw instead of expanding object when expandObjects is empty string', () => {
    // @ts-expect-error: testing empty string as a non-boolean runtime value
    const options: EscapeOptions = { unsafe: { expandObjects: '' } };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('unsafe.expandObjects', 'string')
    );
  });

  it('should expand object to key-value pairs when expandObjects is true and not enumerable', () => {
    const unsafe = Object.defineProperty({}, 'expandObjects', { value: true });

    assert.strictEqual(format(sql, values, { unsafe }), expected);
  });

  it('should throw instead of expanding object when expandObjects is omitted', () => {
    assert.throws(() => format(sql, values), unmarkedObjectToSet);
    assert.throws(
      () => format(sql, values, { unsafe: { expandObjects: false } }),
      unmarkedObjectToSet
    );
  });
});

describe("Can't bypass via object password injection", () => {
  const sql = 'SELECT * FROM `users` WHERE `username` = ? AND `password` = ?';
  const values: [string, { password: boolean }] = ['admin', { password: true }];
  const expected =
    "SELECT * FROM `users` WHERE `username` = 'admin' AND `password` = '[object Object]'";

  it('should not generate a SQL fragment when expandObjects is true', () => {
    assert.strictEqual(format(sql, values, expandObjects), expected);
  });

  it('should throw instead of writing a value when expandObjects is null', () => {
    // @ts-expect-error: testing null as a non-boolean runtime value
    const options: EscapeOptions = { unsafe: { expandObjects: null } };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('unsafe.expandObjects', 'null')
    );
  });

  it('should not generate a SQL fragment when prepared options set expandObjects', () => {
    assert.strictEqual(format(sql, values, preparedExpandObjects), expected);
  });

  it('should throw instead of writing a value when expandObjects is 0', () => {
    // @ts-expect-error: testing 0 as a non-boolean runtime value
    const options: EscapeOptions = { unsafe: { expandObjects: 0 } };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('unsafe.expandObjects', 'number')
    );
  });

  it('should throw instead of writing a value when expandObjects is empty string', () => {
    // @ts-expect-error: testing empty string as a non-boolean runtime value
    const options: EscapeOptions = { unsafe: { expandObjects: '' } };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('unsafe.expandObjects', 'string')
    );
  });

  it('should not generate a SQL fragment when expandObjects is omitted', () => {
    assert.strictEqual(format(sql, values), expected);
  });
});
