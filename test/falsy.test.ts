import type { EscapeOptions } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { format } from '../src/index.ts';
import { notBoolean } from './__utils__/notBoolean.ts';

describe('Safe SET with object parameter', () => {
  const sql = 'UPDATE users SET ?';
  const values = [{ name: 'foo', email: 'bar@test.com' }];
  const expected = "UPDATE users SET `name` = 'foo', `email` = 'bar@test.com'";

  it('should expand object to key-value pairs when stringifyObjects is undefined', () => {
    assert.strictEqual(
      format(sql, values, { stringifyObjects: undefined }),
      expected
    );
  });

  it('should throw instead of expanding object when stringifyObjects is null', () => {
    // @ts-expect-error: testing null as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: null };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('stringifyObjects', 'null')
    );
  });

  it('should expand object to key-value pairs when stringifyObjects is false', () => {
    assert.strictEqual(
      format(sql, values, { stringifyObjects: false }),
      expected
    );
  });

  it('should throw instead of expanding object when stringifyObjects is 0', () => {
    // @ts-expect-error: testing 0 as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: 0 };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('stringifyObjects', 'number')
    );
  });

  it('should throw instead of expanding object when stringifyObjects is empty string', () => {
    // @ts-expect-error: testing empty string as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: '' };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('stringifyObjects', 'string')
    );
  });

  it('should expand object to key-value pairs when stringifyObjects is omitted', () => {
    assert.strictEqual(format(sql, values), expected);
  });
});

describe("Can't bypass via object password injection", () => {
  const sql = 'SELECT * FROM `users` WHERE `username` = ? AND `password` = ?';
  const values: [string, { password: boolean }] = ['admin', { password: true }];
  const expected =
    "SELECT * FROM `users` WHERE `username` = 'admin' AND `password` = '[object Object]'";

  it('should not generate a SQL fragment when stringifyObjects is undefined', () => {
    assert.strictEqual(
      format(sql, values, { stringifyObjects: undefined }),
      expected
    );
  });

  it('should throw instead of writing a value when stringifyObjects is null', () => {
    // @ts-expect-error: testing null as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: null };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('stringifyObjects', 'null')
    );
  });

  it('should not generate a SQL fragment when stringifyObjects is false', () => {
    assert.strictEqual(
      format(sql, values, { stringifyObjects: false }),
      expected
    );
  });

  it('should throw instead of writing a value when stringifyObjects is 0', () => {
    // @ts-expect-error: testing 0 as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: 0 };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('stringifyObjects', 'number')
    );
  });

  it('should throw instead of writing a value when stringifyObjects is empty string', () => {
    // @ts-expect-error: testing empty string as a non-boolean runtime value
    const options: EscapeOptions = { stringifyObjects: '' };

    assert.throws(
      () => format(sql, values, options),
      notBoolean('stringifyObjects', 'string')
    );
  });

  it('should not generate a SQL fragment when stringifyObjects is omitted', () => {
    assert.strictEqual(format(sql, values), expected);
  });
});
