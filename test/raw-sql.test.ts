import { assert, describe, it } from 'poku';
import { escape, format, raw } from '../src/index.ts';

describe('Raw SQL: the passthrough stays narrow', () => {
  it('should emit a developer raw() fragment verbatim', () => {
    assert.strictEqual(escape(raw('NOW()')), 'NOW()');
  });

  it('should emit verbatim only for a real toSqlString function', () => {
    assert.strictEqual(
      format(
        'INSERT INTO logs (created_at) VALUES (?)',
        [{ toSqlString: () => 'NOW()' }],
        false
      ),
      'INSERT INTO logs (created_at) VALUES (NOW())'
    );
  });

  it('should stringify an object whose toSqlString is a string, as untrusted JSON delivers it', () => {
    assert.strictEqual(
      format(
        'INSERT INTO logs (created_at) VALUES (?)',
        [{ toSqlString: 'NOW()' }],
        false
      ),
      "INSERT INTO logs (created_at) VALUES ('[object Object]')"
    );
  });
});
