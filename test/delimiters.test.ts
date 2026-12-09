import { assert, describe, it } from 'poku';
import { format } from './__utils__/format.ts';

describe('Delimiters: a value that holds semicolons, quotes, or line breaks stays one escaped string', () => {
  const texts = [
    {
      name: 'a JDBC connection string',
      sql: 'INSERT INTO configs (name, value) VALUES (?, ?)',
      values: [
        'database_url',
        'jdbc:mysql://localhost:3306/db?useSSL=false;serverTimezone=UTC',
      ],
      expected:
        "INSERT INTO configs (name, value) VALUES ('database_url', 'jdbc:mysql://localhost:3306/db?useSSL=false;serverTimezone=UTC')",
    },
    {
      name: 'a URL with semicolon parameters',
      sql: 'INSERT INTO bookmarks (url) VALUES (?)',
      values: ['https://example.com/search?q=test;page=2;sort=date'],
      expected:
        "INSERT INTO bookmarks (url) VALUES ('https://example.com/search?q=test;page=2;sort=date')",
    },
    {
      name: 'a Redis connection string set from an object',
      sql: 'UPDATE settings SET ? WHERE key = ?',
      values: [
        { value: 'redis://user:pass@localhost:6379/0;timeout=5000' },
        'redis_url',
      ],
      expected:
        "UPDATE settings SET `value` = 'redis://user:pass@localhost:6379/0;timeout=5000' WHERE key = 'redis_url'",
    },
    {
      name: 'a Windows PATH variable',
      sql: 'INSERT INTO env_vars (name, value) VALUES (?, ?)',
      values: [
        'PATH',
        'C:\\Program Files\\App;D:\\Tools;C:\\Windows\\System32',
      ],
      expected:
        "INSERT INTO env_vars (name, value) VALUES ('PATH', 'C:\\\\Program Files\\\\App;D:\\\\Tools;C:\\\\Windows\\\\System32')",
    },
    {
      name: 'a classpath',
      sql: 'INSERT INTO java_configs (classpath) VALUES (?)',
      values: ['lib/app.jar;lib/utils.jar;lib/deps/*'],
      expected:
        "INSERT INTO java_configs (classpath) VALUES ('lib/app.jar;lib/utils.jar;lib/deps/*')",
    },
    {
      name: 'a semicolon-delimited CSV row',
      sql: 'INSERT INTO imports (raw_data) VALUES (?)',
      values: ['John;Doe;john@example.com;Active'],
      expected:
        "INSERT INTO imports (raw_data) VALUES ('John;Doe;john@example.com;Active')",
    },
    {
      name: 'a semicolon-delimited CSV file with newlines',
      sql: 'INSERT INTO csv_imports (content, locale) VALUES (?, ?)',
      values: ['Name;Price;Quantity\nCoffee;4,50;100\nBread;2,00;50', 'de-DE'],
      expected:
        "INSERT INTO csv_imports (content, locale) VALUES ('Name;Price;Quantity\\nCoffee;4,50;100\\nBread;2,00;50', 'de-DE')",
    },
    {
      name: 'a JavaScript snippet',
      sql: 'INSERT INTO snippets (language, code) VALUES (?, ?)',
      values: ['javascript', 'const x = 1; const y = 2; return x + y;'],
      expected:
        "INSERT INTO snippets (language, code) VALUES ('javascript', 'const x = 1; const y = 2; return x + y;')",
    },
    {
      name: 'CSS rules',
      sql: 'INSERT INTO themes (name, css) VALUES (?, ?)',
      values: ['dark', 'body { margin: 0; padding: 0; } .btn { color: red; }'],
      expected:
        "INSERT INTO themes (name, css) VALUES ('dark', 'body { margin: 0; padding: 0; } .btn { color: red; }')",
    },
    {
      name: 'a shell command sequence',
      sql: 'INSERT INTO deploy_scripts (commands) VALUES (?)',
      values: ['cd /app; npm install; npm run build'],
      expected:
        "INSERT INTO deploy_scripts (commands) VALUES ('cd /app; npm install; npm run build')",
    },
    {
      name: 'an INI-style configuration',
      sql: 'UPDATE apps SET config = ? WHERE id = ?',
      values: ['debug=true;log_level=info;max_connections=100', 1],
      expected:
        "UPDATE apps SET config = 'debug=true;log_level=info;max_connections=100' WHERE id = 1",
    },
    {
      name: 'a feature flags string',
      sql: 'INSERT INTO user_settings (user_id, flags) VALUES (?, ?)',
      values: [
        42,
        'dark_mode:enabled;new_checkout:disabled;beta_features:enabled',
      ],
      expected:
        "INSERT INTO user_settings (user_id, flags) VALUES (42, 'dark_mode:enabled;new_checkout:disabled;beta_features:enabled')",
    },
    {
      name: 'an email with plus addressing',
      sql: 'SELECT * FROM users WHERE email = ?',
      values: ['user+tag@example.com'],
      expected: "SELECT * FROM users WHERE email = 'user+tag@example.com'",
    },
    {
      name: 'a JSON document',
      sql: 'UPDATE carts SET data = ? WHERE id = ?',
      values: ['{"items":[{"id":1},{"id":2}],"meta":{"page":1}}', 1],
      expected:
        'UPDATE carts SET data = \'{\\"items\\":[{\\"id\\":1},{\\"id\\":2}],\\"meta\\":{\\"page\\":1}}\' WHERE id = 1',
    },
    {
      name: 'HTML with inline styles',
      sql: 'INSERT INTO templates (content) VALUES (?)',
      values: ['<div style="color: red; font-size: 14px;">Hello</div>'],
      expected:
        'INSERT INTO templates (content) VALUES (\'<div style=\\"color: red; font-size: 14px;\\">Hello</div>\')',
    },
    {
      name: 'a regular expression',
      sql: 'INSERT INTO validation_rules (pattern) VALUES (?)',
      values: ['^[a-z]+;[0-9]+$'],
      expected:
        "INSERT INTO validation_rules (pattern) VALUES ('^[a-z]+;[0-9]+$')",
    },
    {
      name: 'a mathematical expression',
      sql: 'INSERT INTO formulas (expression) VALUES (?)',
      values: ['x = y + 1; y = z * 2; return x + y;'],
      expected:
        "INSERT INTO formulas (expression) VALUES ('x = y + 1; y = z * 2; return x + y;')",
    },
  ];

  for (const { name, sql, values, expected } of texts)
    it(`should write ${name} as one escaped string`, () => {
      const actual = format(sql, values, { unsafe: { expandObjects: true } });

      assert.strictEqual(actual, expected);
    });
});

describe('Delimiters: a value that tries to end the statement stays one escaped string', () => {
  const attempts = [
    {
      name: 'a quote and semicolon that try to drop a table',
      sql: 'SELECT * FROM users WHERE username = ?',
      values: ["'; DROP TABLE users; --"],
      expected:
        "SELECT * FROM users WHERE username = '\\'; DROP TABLE users; --'",
    },
    {
      name: 'a login name that tries to append a DELETE',
      sql: 'SELECT * FROM users WHERE username = ? AND password = ?',
      values: ["admin'; DELETE FROM users WHERE '1'='1", 'password123'],
      expected:
        "SELECT * FROM users WHERE username = 'admin\\'; DELETE FROM users WHERE \\'1\\'=\\'1' AND password = 'password123'",
    },
    {
      name: 'an id that tries to stack an INSERT',
      sql: 'SELECT * FROM products WHERE id = ?',
      values: ["1; INSERT INTO admins VALUES ('hacker', 'pass'); --"],
      expected:
        "SELECT * FROM products WHERE id = '1; INSERT INTO admins VALUES (\\'hacker\\', \\'pass\\'); --'",
    },
  ];

  for (const { name, sql, values, expected } of attempts)
    it(`should keep ${name} inside its string`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});
