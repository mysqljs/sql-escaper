import { assert, describe, it } from 'poku';
import { format, raw } from '../src/index.ts';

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
      const actual = format(sql, values);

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

describe('Delimiters: the placeholders inside expressions and session assignments take their values in order', () => {
  const queries = [
    {
      name: 'a CASE that maps status labels',
      sql: 'SELECT id, CASE status WHEN ? THEN ? WHEN ? THEN ? WHEN ? THEN ? ELSE ? END AS status_label FROM orders',
      values: [
        'pending',
        'Pending',
        'shipped',
        'Shipped',
        'delivered',
        'Delivered',
        'Unknown',
      ],
      expected:
        "SELECT id, CASE status WHEN 'pending' THEN 'Pending' WHEN 'shipped' THEN 'Shipped' WHEN 'delivered' THEN 'Delivered' ELSE 'Unknown' END AS status_label FROM orders",
    },
    {
      name: 'a CASE that picks pricing tiers',
      sql: 'SELECT product_id, CASE WHEN quantity >= ? THEN price * ? WHEN quantity >= ? THEN price * ? ELSE price END AS final_price FROM cart',
      values: [100, 0.8, 50, 0.9],
      expected:
        'SELECT product_id, CASE WHEN quantity >= 100 THEN price * 0.8 WHEN quantity >= 50 THEN price * 0.9 ELSE price END AS final_price FROM cart',
    },
    {
      name: 'a CASE that maps role permissions',
      sql: 'SELECT user_id, CASE role WHEN ? THEN ? WHEN ? THEN ? ELSE ? END AS can_delete FROM users WHERE id = ?',
      values: ['admin', true, 'moderator', true, false, 42],
      expected:
        "SELECT user_id, CASE role WHEN 'admin' THEN true WHEN 'moderator' THEN true ELSE false END AS can_delete FROM users WHERE id = 42",
    },
    {
      name: 'a COALESCE fallback chain',
      sql: 'SELECT COALESCE(display_name, username, ?) AS name FROM users WHERE id = ?',
      values: ['Anonymous User', 123],
      expected:
        "SELECT COALESCE(display_name, username, 'Anonymous User') AS name FROM users WHERE id = 123",
    },
    {
      name: 'a query that falls back with IFNULL',
      sql: 'SELECT id, name, IFNULL(promo_price, regular_price) AS price FROM products WHERE category = ?',
      values: ['electronics'],
      expected:
        "SELECT id, name, IFNULL(promo_price, regular_price) AS price FROM products WHERE category = 'electronics'",
    },
    {
      name: 'a COALESCE fallback to a default address',
      sql: 'SELECT COALESCE(shipping_address, billing_address, ?) AS address FROM orders WHERE id = ?',
      values: ['No address provided', 456],
      expected:
        "SELECT COALESCE(shipping_address, billing_address, 'No address provided') AS address FROM orders WHERE id = 456",
    },
    {
      name: 'an IF that picks an availability label',
      sql: 'SELECT name, IF(stock > ?, ?, ?) AS availability FROM products',
      values: [0, 'In Stock', 'Out of Stock'],
      expected:
        "SELECT name, IF(stock > 0, 'In Stock', 'Out of Stock') AS availability FROM products",
    },
    {
      name: 'an IF that compares with a raw NOW()',
      sql: 'SELECT email, IF(expires_at > ?, ?, ?) AS status FROM subscriptions',
      values: [raw('NOW()'), 'active', 'expired'],
      expected:
        "SELECT email, IF(expires_at > NOW(), 'active', 'expired') AS status FROM subscriptions",
    },
    {
      name: 'session variables set for audit triggers',
      sql: 'SET @current_user_id = ?, @current_user_ip = ?',
      values: [42, '192.168.1.100'],
      expected: "SET @current_user_id = 42, @current_user_ip = '192.168.1.100'",
    },
    {
      name: 'a session time zone',
      sql: 'SET time_zone = ?',
      values: ['-03:00'],
      expected: "SET time_zone = '-03:00'",
    },
    {
      name: 'an INSERT of an order total',
      sql: 'INSERT INTO orders (customer_id, total) VALUES (?, ?)',
      values: [100, 250.5],
      expected: 'INSERT INTO orders (customer_id, total) VALUES (100, 250.5)',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind the values of ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});

describe('Delimiters: comment markers decide which placeholders take a value', () => {
  const queries = [
    {
      name: 'only the placeholder after a leading block comment',
      sql: '/* request_id: ? */ SELECT * FROM users WHERE id = ?',
      values: [42],
      expected: '/* request_id: ? */ SELECT * FROM users WHERE id = 42',
    },
    {
      name: 'the placeholder after a block comment',
      sql: 'SELECT * FROM products /* filter */ WHERE active = ?',
      values: [true],
      expected: 'SELECT * FROM products /* filter */ WHERE active = true',
    },
    {
      name: 'the placeholder after a line comment',
      sql: 'SELECT * FROM users -- get all users\nWHERE status = ?',
      values: ['active'],
      expected: "SELECT * FROM users -- get all users\nWHERE status = 'active'",
    },
    {
      name: 'the placeholder after two dashes that start no comment',
      sql: 'SELECT 1--2, ?',
      values: ['VAL'],
      expected: "SELECT 1--2, 'VAL'",
    },
    {
      name: 'the placeholders inside and after an executable comment',
      sql: 'SELECT /*!40101 ? */ , ?',
      values: ['A', 'B'],
      expected: "SELECT /*!40101 'A' */ , 'B'",
    },
    {
      name: 'the placeholder inside an optimizer hint',
      sql: 'SELECT /*+ MAX_EXECUTION_TIME(?) */ id FROM t',
      values: [1000],
      expected: 'SELECT /*+ MAX_EXECUTION_TIME(1000) */ id FROM t',
    },
  ];

  for (const { name, sql, values, expected } of queries)
    it(`should bind ${name}`, () => {
      const actual = format(sql, values);

      assert.strictEqual(actual, expected);
    });
});
