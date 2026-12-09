import type { SqlValue } from '../src/index.ts';
import { assert, describe, it } from 'poku';
import { compile, createOptions } from '../src/index.ts';
import { ambiguousQuoteAt } from './__utils__/ambiguousQuoteAt.ts';
import { argumentAfterOptions } from './__utils__/argumentAfterOptions.ts';
import { callWith } from './__utils__/callWith.ts';
import { hiddenCommentDelimiterAt } from './__utils__/hiddenCommentDelimiterAt.ts';
import { listBufferOrDateToSet } from './__utils__/listBufferOrDateToSet.ts';
import { noTextToWrite } from './__utils__/noTextToWrite.ts';
import { notObject } from './__utils__/notObject.ts';
import { placeholderInVersionAt } from './__utils__/placeholderInVersionAt.ts';
import { sqlNotString } from './__utils__/sqlNotString.ts';
import { unknownOption } from './__utils__/unknownOption.ts';
import { unmarkedObjectToSet } from './__utils__/unmarkedObjectToSet.ts';
import { valuesNotArray } from './__utils__/valuesNotArray.ts';
import { withoutPrototype } from './__utils__/withoutPrototype.ts';

const argumentAfterValues = {
  name: 'TypeError',
  message:
    'received an argument after values: a plan takes only the values, and the options go to compile',
};

describe('compile: a plan writes its query with each array of values it is given', () => {
  it('should give each value the next placeholder, on every use of the same plan', () => {
    const plan = compile('SELECT ?? FROM t WHERE id = ? AND note = ?');
    const all = plan.format(['email', 42, "it's"]);
    const fewer = plan.format(['email']);
    const more = plan.format(['email', 42, "it's", 'left over']);
    const again = plan.format(['name', 7, null]);

    assert.strictEqual(
      all,
      "SELECT `email` FROM t WHERE id = 42 AND note = 'it\\'s'"
    );
    assert.strictEqual(
      fewer,
      'SELECT `email` FROM t WHERE id = ? AND note = ?'
    );
    assert.strictEqual(
      more,
      "SELECT `email` FROM t WHERE id = 42 AND note = 'it\\'s'"
    );
    assert.strictEqual(
      again,
      'SELECT `name` FROM t WHERE id = 7 AND note = NULL'
    );
  });

  it('should leave a named placeholder as written, as format does', () => {
    const plan = compile('SELECT :column FROM t WHERE id = ? AND note = :note');
    const written = plan.format([42]);

    assert.strictEqual(
      written,
      'SELECT :column FROM t WHERE id = 42 AND note = :note'
    );
  });

  it('should return the query as written with no values or an empty array', () => {
    const plan = compile('SELECT ??, ? FROM t');
    const withoutValues = plan.format();
    const withEmptyArray = plan.format([]);

    assert.strictEqual(withoutValues, 'SELECT ??, ? FROM t');
    assert.strictEqual(withEmptyArray, 'SELECT ??, ? FROM t');
  });

  it('should keep the options it read, whatever later happens to the object passed in', () => {
    const options = { sqlMode: { noBackslashEscapes: true } };
    const plan = compile('SELECT ?', options);

    options.sqlMode.noBackslashEscapes = false;

    const written = plan.format(["it's"]);

    assert.strictEqual(written, "SELECT 'it''s'");
  });

  it('should take options that createOptions returned', () => {
    const plan = compile(
      'SELECT ?',
      createOptions({ sqlMode: { noBackslashEscapes: true } })
    );
    const written = plan.format(["it's"]);

    assert.strictEqual(written, "SELECT 'it''s'");
  });

  it('should answer whether each placeholder is in a SET clause the same, whichever placeholder a value needed first', () => {
    const sql = 'SELECT * FROM t WHERE a = ?; UPDATE t SET ?';
    const options = { unsafe: { expandObjects: true } };
    const plan = compile(sql, options);
    const laterFirst = plan.format([1, { b: 2 }]);
    const earlierAfter = plan.format([{ b: 2 }, { b: 2 }]);

    assert.strictEqual(
      laterFirst,
      'SELECT * FROM t WHERE a = 1; UPDATE t SET `b` = 2'
    );
    assert.strictEqual(
      earlierAfter,
      "SELECT * FROM t WHERE a = '[object Object]'; UPDATE t SET `b` = 2"
    );
  });

  it('should be frozen, so no code can replace how it writes the query', () => {
    const plan = compile('SELECT ?');

    assert.strictEqual(Object.isFrozen(plan), true);
  });
});

describe('compile: a plan runs the checks that depend on the value at each placeholder, as format does', () => {
  it('should read no comment where values that write nothing leave a dash between a letter and a space', () => {
    const plan = compile('SELECT a?-? x');
    const written = plan.format([[], []]);

    assert.strictEqual(written, 'SELECT a- x');
  });

  it('should expect key = value pairs right after ON DUPLICATE KEY UPDATE', () => {
    const plan = compile('INSERT INTO t SET a = 1 ON DUPLICATE KEY UPDATE?');

    assert.throws(callWith(plan.format, [{ a: 2 }]), unmarkedObjectToSet);
  });

  it('should report a value with no text before an ambiguous quote after it, where no SET clause expects the value', () => {
    const plan = compile("SELECT * FROM t WHERE a IN (?) AND b = 'C:\\'", {
      sqlMode: { noBackslashEscapes: true },
      unsafe: { expandObjects: true },
    });

    assert.throws(callWith(plan.format, [withoutPrototype({})]), noTextToWrite);
  });

  it('should expect key = value pairs even when reading the value from the array writes a SQL string elsewhere', () => {
    const options = { unsafe: { toSqlString: true } };
    const plan = compile('UPDATE t SET ?', options);
    const now = compile('?', options);
    const values: SqlValue[] = [];

    Object.defineProperty(values, 0, {
      get: () => {
        now.format([{ toSqlString: () => 'NOW()' }]);

        return [1];
      },
    });

    assert.throws(callWith(plan.format, values), listBufferOrDateToSet);
  });
});

describe('compile: it throws only what format throws whatever the values', () => {
  it('should reject a query that is not a string', () => {
    assert.throws(callWith(compile, 42), sqlNotString);
  });

  it('should read the options even for a query without a placeholder, as format reads them for values to write', () => {
    assert.throws(
      callWith(compile, 'SELECT 1', { timezon: 'Z' }),
      unknownOption('timezon', 'timezone, sqlMode, and unsafe')
    );
    assert.throws(
      callWith(compile, 'SELECT 1', true),
      notObject('argument options', 'boolean')
    );
  });

  it('should report the options before a query that is not a string, as format does', () => {
    assert.throws(
      callWith(compile, 42, { timezon: 'Z' }),
      unknownOption('timezon', 'timezone, sqlMode, and unsafe')
    );
  });

  it('should reject an argument after the options, even after an undefined one', () => {
    assert.throws(
      callWith(compile, 'SELECT ?', undefined, { timezone: 'Z' }),
      argumentAfterOptions
    );
    assert.throws(
      callWith(compile, 'SELECT ?', undefined, undefined, { timezone: 'Z' }),
      argumentAfterOptions
    );
  });

  it('should leave to the plan an ambiguous quote that only placeholders with values reach', () => {
    const plan = compile("SELECT 'C:\\' AS dir, ? AS name", {
      sqlMode: { noBackslashEscapes: true },
    });
    const withoutValues = plan.format();

    assert.strictEqual(withoutValues, "SELECT 'C:\\' AS dir, ? AS name");
    assert.throws(callWith(plan.format, ["it's"]), ambiguousQuoteAt(11));
    assert.throws(callWith(plan.format, ["it's"]), ambiguousQuoteAt(11));
  });

  it('should leave to the plan a placeholder in the version of an executable comment', () => {
    const plan = compile(
      'SELECT * FROM users WHERE id > 0 /*!!? AND id = 1 */'
    );
    const withoutValues = plan.format([]);

    assert.strictEqual(
      withoutValues,
      'SELECT * FROM users WHERE id > 0 /*!!? AND id = 1 */'
    );
    assert.throws(callWith(plan.format, [1]), placeholderInVersionAt(37));
  });

  it('should leave to the plan a value left over for a placeholder that a server reads after a hidden comment end, on every use', () => {
    const plan = compile("SELECT 1 /*!99999 '*/, ? -- ' */");

    assert.throws(
      callWith(plan.format, ['x']),
      hiddenCommentDelimiterAt('*/', 19)
    );
    assert.throws(
      callWith(plan.format, ['x']),
      hiddenCommentDelimiterAt('*/', 19)
    );
  });
});

describe("compile: a plan's format takes only the values", () => {
  it('should reject values that are not an array', () => {
    const plan = compile('SELECT ?');

    assert.throws(callWith(plan.format, 42), valuesNotArray('number'));
  });

  it('should reject an argument after the values, such as options that belong to compile, even after an undefined one', () => {
    const plan = compile('SELECT ?');

    assert.throws(
      callWith(plan.format, ["it's"], {
        sqlMode: { noBackslashEscapes: true },
      }),
      argumentAfterValues
    );
    assert.throws(
      callWith(plan.format, ["it's"], undefined, {
        sqlMode: { noBackslashEscapes: true },
      }),
      argumentAfterValues
    );
  });
});
